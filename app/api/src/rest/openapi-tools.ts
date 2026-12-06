import { readFile } from 'node:fs/promises';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { parse } from 'yaml';
import type { Upstream } from '../config/upstreams.js';
import { executeRestCall, type HttpMethod, type RestCallOptions } from './rest-call.js';
import type { RestTool, RestToolSource } from './rest-tools.js';

type Json = Record<string, unknown>;
type Location = 'path' | 'query' | 'header';

interface ArgumentTarget {
  name: string;
  in: Location | 'body';
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch'] as const;
const RESERVED_HEADERS = new Set(['authorization', 'accept', 'content-type']);

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads an OpenAPI 3.0 or 3.1 document (JSON or YAML) from a file path or an http(s) URL. */
export async function loadOpenApiSpec(location: string, timeoutMs: number): Promise<Json> {
  let text: string;
  try {
    if (/^https?:\/\//.test(location)) {
      const response = await fetch(location, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      text = await response.text();
    } else {
      text = await readFile(location, 'utf8');
    }
  } catch (error) {
    throw new Error(`cannot read OpenAPI spec ${location}: ${error instanceof Error ? error.message : String(error)}`);
  }
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (error) {
    throw new Error(`OpenAPI spec ${location} is not valid JSON or YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isObject(doc) || typeof doc.openapi !== 'string' || !/^3\.[01]\./.test(doc.openapi)) {
    throw new Error(`OpenAPI spec ${location}: only OpenAPI 3.0 and 3.1 are supported`);
  }
  return doc;
}

function pointer(spec: Json, ref: string): unknown {
  if (!ref.startsWith('#/')) {
    throw new Error(`only local $ref is supported, got "${ref}"`);
  }
  let node: unknown = spec;
  for (const part of ref.slice(2).split('/')) {
    const key = decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isObject(node) || !(key in node)) {
      throw new Error(`unresolved $ref "${ref}"`);
    }
    node = node[key];
  }
  return node;
}

/** Inlines local $ref values; a reference cycle becomes an empty schema. */
function deref(spec: Json, value: unknown, seen: string[] = []): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown): unknown => deref(spec, item, seen));
  }
  if (!isObject(value)) {
    return value;
  }
  if (typeof value.$ref === 'string') {
    if (seen.includes(value.$ref)) {
      return {};
    }
    return deref(spec, pointer(spec, value.$ref), [...seen, value.$ref]);
  }
  const out: Json = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = deref(spec, item, seen);
  }
  return out;
}

/** Turns OpenAPI 3.0 `nullable` into a JSON Schema type list and drops keywords MCP clients do not need. */
function toJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(toJsonSchema);
  }
  if (!isObject(value)) {
    return value;
  }
  const out: Json = {};
  for (const [key, item] of Object.entries(value)) {
    if (key !== 'nullable' && key !== 'xml' && key !== 'externalDocs') {
      out[key] = toJsonSchema(item);
    }
  }
  if (value.nullable === true && typeof value.type === 'string') {
    out.type = [value.type, 'null'];
  }
  return out;
}

function toolName(operationId: string): string {
  return operationId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

function describe(operation: Json): string | undefined {
  const parts = [operation.summary, operation.description].filter((p): p is string => typeof p === 'string' && p.trim() !== '');
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

interface Operation {
  method: HttpMethod;
  path: string;
  operation: Json;
  pathParameters: unknown[];
}

function operationsById(spec: Json): Map<string, Operation[]> {
  const byId = new Map<string, Operation[]>();
  const paths = isObject(spec.paths) ? spec.paths : {};
  for (const [path, item] of Object.entries(paths)) {
    if (!isObject(item)) {
      continue;
    }
    for (const method of METHODS) {
      const operation = item[method];
      if (!isObject(operation) || typeof operation.operationId !== 'string') {
        continue;
      }
      const list = byId.get(operation.operationId) ?? [];
      list.push({ method: method.toUpperCase() as HttpMethod, path, operation, pathParameters: Array.isArray(item.parameters) ? item.parameters : [] });
      byId.set(operation.operationId, list);
    }
  }
  return byId;
}

function buildTool(upstream: Upstream, spec: Json, id: string, op: Operation, override: string | undefined, options: RestCallOptions): RestTool {
  const at = `${upstream.name}: operation ${id}`;
  const merged = new Map<string, Json>();
  for (const raw of [...op.pathParameters, ...(Array.isArray(op.operation.parameters) ? op.operation.parameters : [])]) {
    const param = deref(spec, raw);
    if (isObject(param) && typeof param.name === 'string' && typeof param.in === 'string') {
      merged.set(`${param.in}:${param.name}`, param);
    }
  }

  const properties: Json = {};
  const required: string[] = [];
  const targets = new Map<string, ArgumentTarget>();
  const add = (key: string, target: ArgumentTarget, schema: Json, isRequired: boolean): void => {
    if (targets.has(key)) {
      throw new Error(`${at}: argument "${key}" is defined twice`);
    }
    targets.set(key, target);
    properties[key] = schema;
    if (isRequired) {
      required.push(key);
    }
  };

  for (const param of merged.values()) {
    const location = param.in as string;
    const name = param.name as string;
    if (location === 'cookie' || (location === 'header' && RESERVED_HEADERS.has(name.toLowerCase()))) {
      continue;
    }
    if (location !== 'path' && location !== 'query' && location !== 'header') {
      continue;
    }
    const schema = toJsonSchema(isObject(param.schema) ? param.schema : { type: 'string' }) as Json;
    const withDescription = typeof param.description === 'string' ? { ...schema, description: param.description } : schema;
    add(name, { name, in: location }, withDescription, location === 'path' || param.required === true);
  }

  const requestBody = deref(spec, op.operation.requestBody);
  if (isObject(requestBody) && isObject(requestBody.content)) {
    const media = Object.entries(requestBody.content).find(([type]: [string, unknown]): boolean => /^application\/([\w.+-]+\+)?json/.test(type));
    if (media === undefined) {
      throw new Error(`${at}: only JSON request bodies are supported`);
    }
    const schema = toJsonSchema(isObject(media[1]) && isObject(media[1].schema) ? media[1].schema : {}) as Json;
    const withDescription = typeof requestBody.description === 'string' ? { ...schema, description: requestBody.description } : schema;
    add('body', { name: 'body', in: 'body' }, withDescription, requestBody.required === true);
  }

  const description = override ?? describe(op.operation);
  const definition: Tool = {
    name: toolName(id),
    ...(description !== undefined && { description }),
    inputSchema: { type: 'object', properties: properties as Record<string, object>, ...(required.length > 0 && { required }) },
    annotations: { readOnlyHint: op.method === 'GET' },
  };

  return {
    definition,
    call: (args, context): Promise<CallToolResult> => {
      const parts: Record<Location, Record<string, unknown>> = { path: {}, query: {}, header: {} };
      let body: unknown;
      for (const [key, value] of Object.entries(args)) {
        const target = targets.get(key);
        if (target === undefined) {
          continue;
        }
        if (target.in === 'body') {
          body = value;
        } else {
          parts[target.in][target.name] = value;
        }
      }
      return executeRestCall({ method: op.method, path: op.path, pathParams: parts.path, query: parts.query, headers: parts.header, body }, context, options);
    },
  };
}

/** Builds one tool per allowed operationId; throws when an allowed operation is missing, ambiguous or unusable. */
export function buildOpenApiTools(upstream: Upstream, spec: Json, options: RestCallOptions): RestTool[] {
  const config = upstream.openapi;
  if (config === undefined) {
    return [];
  }
  const byId = operationsById(spec);
  return config.operations.map((id: string): RestTool => {
    const found = byId.get(id) ?? [];
    if (found.length === 0) {
      throw new Error(`${upstream.name}: operation ${id} is not in the OpenAPI spec`);
    }
    if (found.length > 1) {
      throw new Error(`${upstream.name}: operationId ${id} appears ${found.length} times in the OpenAPI spec`);
    }
    return buildTool(upstream, spec, id, found[0]!, config.descriptions[id], options);
  });
}

/** Tool source for rest upstreams with an `openapi` block; specs are loaded once at startup. */
export class OpenApiToolSource implements RestToolSource {
  private constructor(
    private readonly specs: Map<string, Json>,
    private readonly options: RestCallOptions,
  ) {}

  static async load(upstreams: Upstream[], options: RestCallOptions): Promise<OpenApiToolSource> {
    const specs = new Map<string, Json>();
    for (const upstream of upstreams) {
      if (upstream.type === 'rest' && upstream.openapi !== undefined) {
        specs.set(upstream.name, await loadOpenApiSpec(upstream.openapi.spec, options.timeoutMs));
      }
    }
    return new OpenApiToolSource(specs, options);
  }

  tools(upstream: Upstream): RestTool[] | undefined {
    const spec = this.specs.get(upstream.name);
    if (spec === undefined) {
      return undefined;
    }
    return buildOpenApiTools(upstream, spec, this.options);
  }
}
