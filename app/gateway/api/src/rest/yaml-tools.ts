import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { Upstream } from '../config/upstreams.js';
import { executeRestCall, type HttpMethod, type RestCallOptions } from './rest-call.js';
import type { RestTool, RestToolSource } from './rest-tools.js';

export type YamlParamLocation = 'path' | 'query' | 'header' | 'body';
export type YamlParamType = 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object';

export interface YamlParam {
  name: string;
  in: YamlParamLocation;
  type: YamlParamType;
  required: boolean;
  description?: string;
  items?: YamlParamType;
  enum?: unknown[];
}

/** One hand written tool of a rest upstream without an OpenAPI spec. */
export interface YamlToolConfig {
  name: string;
  description?: string;
  method: HttpMethod;
  path: string;
  readOnly: boolean;
  parameters: YamlParam[];
}

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const LOCATIONS: YamlParamLocation[] = ['path', 'query', 'header', 'body'];
const TYPES: YamlParamType[] = ['string', 'integer', 'number', 'boolean', 'array', 'object'];
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_HEADERS = new Set(['authorization', 'accept', 'content-type']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function placeholders(path: string): string[] {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((m: RegExpMatchArray): string => m[1]!);
}

function parseParam(value: unknown, at: string, problems: string[]): YamlParam | undefined {
  if (!isObject(value)) {
    problems.push(`${at} must be a mapping`);
    return undefined;
  }
  const { name, in: location = 'query', type = 'string', required = false, description, items, enum: values } = value;
  const before = problems.length;
  if (typeof name !== 'string' || name.trim() === '') {
    problems.push(`${at}.name must be a non empty string`);
  }
  if (!LOCATIONS.includes(location as YamlParamLocation)) {
    problems.push(`${at}.in must be one of ${LOCATIONS.join(', ')}`);
  }
  if (!TYPES.includes(type as YamlParamType)) {
    problems.push(`${at}.type must be one of ${TYPES.join(', ')}`);
  }
  if (typeof required !== 'boolean') {
    problems.push(`${at}.required must be true or false`);
  }
  if (description !== undefined && typeof description !== 'string') {
    problems.push(`${at}.description must be text`);
  }
  if (items !== undefined && (type !== 'array' || !TYPES.includes(items as YamlParamType))) {
    problems.push(`${at}.items is only allowed with type array and must be a type`);
  }
  if (values !== undefined && (!Array.isArray(values) || values.length === 0)) {
    problems.push(`${at}.enum must be a non empty list`);
  }
  if (location === 'header' && typeof name === 'string' && RESERVED_HEADERS.has(name.toLowerCase())) {
    problems.push(`${at}.name: header ${name} is set by the gateway`);
  }
  if (problems.length > before) {
    return undefined;
  }
  return {
    name: name as string,
    in: location as YamlParamLocation,
    type: type as YamlParamType,
    required: location === 'path' || (required as boolean),
    ...(description !== undefined && { description: description as string }),
    ...(items !== undefined && { items: items as YamlParamType }),
    ...(values !== undefined && { enum: values as unknown[] }),
  };
}

function parseTool(value: unknown, at: string, problems: string[]): YamlToolConfig | undefined {
  if (!isObject(value)) {
    problems.push(`${at} must be a mapping`);
    return undefined;
  }
  const { name, description, method, path, read_only: readOnly, parameters = [] } = value;
  const before = problems.length;
  const upper = typeof method === 'string' ? (method.toUpperCase() as HttpMethod) : undefined;
  if (typeof name !== 'string' || !TOOL_NAME.test(name)) {
    problems.push(`${at}.name must match ${TOOL_NAME.source}`);
  }
  if (description !== undefined && typeof description !== 'string') {
    problems.push(`${at}.description must be text`);
  }
  if (upper === undefined || !METHODS.includes(upper)) {
    problems.push(`${at}.method must be one of ${METHODS.join(', ')}`);
  }
  if (typeof path !== 'string' || !path.startsWith('/')) {
    problems.push(`${at}.path must start with /`);
  }
  if (readOnly !== undefined && typeof readOnly !== 'boolean') {
    problems.push(`${at}.read_only must be true or false`);
  }
  if (!Array.isArray(parameters)) {
    problems.push(`${at}.parameters must be a list`);
    return undefined;
  }
  const params = parameters.map((p: unknown, i: number): YamlParam | undefined => parseParam(p, `${at}.parameters[${i}]`, problems));
  if (problems.length > before) {
    return undefined;
  }
  const list = params as YamlParam[];
  const names = new Set<string>();
  for (const param of list) {
    if (names.has(param.name)) {
      problems.push(`${at}.parameters: "${param.name}" is defined twice`);
    }
    names.add(param.name);
  }
  const inPath = placeholders(path as string);
  for (const placeholder of inPath) {
    if (!list.some((p: YamlParam): boolean => p.in === 'path' && p.name === placeholder)) {
      problems.push(`${at}.path: {${placeholder}} has no path parameter`);
    }
  }
  for (const param of list.filter((p: YamlParam): boolean => p.in === 'path')) {
    if (!inPath.includes(param.name)) {
      problems.push(`${at}.parameters: path parameter "${param.name}" is not in the path`);
    }
  }
  if (problems.length > before) {
    return undefined;
  }
  return {
    name: name as string,
    ...(description !== undefined && { description: description as string }),
    method: upper!,
    path: path as string,
    readOnly: (readOnly as boolean | undefined) ?? upper === 'GET',
    parameters: list,
  };
}

/** Validates the `tools` block of a rest upstream; problems are appended to the list. */
export function parseYamlTools(value: unknown, at: string, problems: string[]): YamlToolConfig[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${at} must be a non empty list`);
    return undefined;
  }
  const before = problems.length;
  const tools = value.map((tool: unknown, i: number): YamlToolConfig | undefined => parseTool(tool, `${at}[${i}]`, problems));
  const seen = new Set<string>();
  for (const tool of tools) {
    if (tool === undefined) {
      continue;
    }
    if (seen.has(tool.name)) {
      problems.push(`${at}: duplicate tool name "${tool.name}"`);
    }
    seen.add(tool.name);
  }
  return problems.length > before ? undefined : (tools as YamlToolConfig[]);
}

function schema(param: YamlParam): Record<string, unknown> {
  return {
    type: param.type,
    ...(param.items !== undefined && { items: { type: param.items } }),
    ...(param.enum !== undefined && { enum: param.enum }),
    ...(param.description !== undefined && { description: param.description }),
  };
}

/** Builds an MCP tool that sends its arguments to the configured method and path. */
export function buildYamlTool(config: YamlToolConfig, options: RestCallOptions): RestTool {
  const properties = Object.fromEntries(config.parameters.map((p: YamlParam): [string, Record<string, unknown>] => [p.name, schema(p)]));
  const required = config.parameters.filter((p: YamlParam): boolean => p.required).map((p: YamlParam): string => p.name);
  const definition: Tool = {
    name: config.name,
    ...(config.description !== undefined && { description: config.description }),
    inputSchema: { type: 'object', properties, ...(required.length > 0 && { required }) },
    annotations: { readOnlyHint: config.readOnly },
  };
  const hasBody = config.parameters.some((p: YamlParam): boolean => p.in === 'body');
  return {
    definition,
    call: (args, context): Promise<CallToolResult> => {
      const parts: Record<YamlParamLocation, Record<string, unknown>> = { path: {}, query: {}, header: {}, body: {} };
      for (const param of config.parameters) {
        if (args[param.name] !== undefined) {
          parts[param.in][param.name] = args[param.name];
        }
      }
      return executeRestCall(
        { method: config.method, path: config.path, pathParams: parts.path, query: parts.query, headers: parts.header, ...(hasBody && { body: parts.body }) },
        context,
        options,
      );
    },
  };
}

/** Tool source for rest upstreams with a hand written `tools` block. */
export class YamlToolSource implements RestToolSource {
  constructor(private readonly options: RestCallOptions) {}

  tools(upstream: Upstream): RestTool[] | undefined {
    return upstream.tools?.map((tool: YamlToolConfig): RestTool => buildYamlTool(tool, this.options));
  }
}
