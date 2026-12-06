import { isAbsolute, resolve } from 'node:path';
import { parse } from 'yaml';
import { parseYamlTools, type YamlToolConfig } from '../rest/yaml-tools.js';

export type UpstreamAuthType = 'bearer' | 'basic' | 'api_key';
export type UpstreamAuthMode = 'shared' | 'per_user';
export type UpstreamType = 'mcp' | 'rest';

/** `header` is the header name for type api_key. */
export type UpstreamAuth = { type: UpstreamAuthType; header?: string } & ({ mode: 'shared'; secretEnv: string } | { mode: 'per_user' });

/** OpenAPI source of a rest upstream: spec file path or URL, allowed operationIds, optional description overrides. */
export interface OpenApiConfig {
  spec: string;
  operations: string[];
  descriptions: Record<string, string>;
}

export interface Upstream {
  name: string;
  type: UpstreamType;
  url: string;
  auth: UpstreamAuth;
  openapi?: OpenApiConfig;
  tools?: YamlToolConfig[];
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ENV_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const HEADER_PATTERN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const RESERVED_KEY_HEADERS = new Set(['accept', 'content-type', 'content-length', 'host', 'cookie', 'mcp-session-id', 'mcp-protocol-version']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseOpenApi(value: unknown, at: string, baseDir: string, problems: string[]): OpenApiConfig | undefined {
  if (!isObject(value)) {
    problems.push(`${at} must be a mapping`);
    return undefined;
  }
  const { spec, operations, descriptions = {} } = value;
  const before = problems.length;
  if (typeof spec !== 'string' || spec.trim() === '') {
    problems.push(`${at}.spec must be a file path or an http(s) URL`);
  }
  if (!Array.isArray(operations) || operations.length === 0 || !operations.every((o) => typeof o === 'string' && o !== '')) {
    problems.push(`${at}.operations must be a non empty list of operationIds`);
  }
  if (!isObject(descriptions) || !Object.values(descriptions).every((d) => typeof d === 'string')) {
    problems.push(`${at}.descriptions must map operationIds to text`);
  } else if (Array.isArray(operations)) {
    for (const id of Object.keys(descriptions)) {
      if (!operations.includes(id)) {
        problems.push(`${at}.descriptions.${id} is not in operations`);
      }
    }
  }
  if (problems.length > before) {
    return undefined;
  }
  const location = (spec as string).trim();
  return {
    spec: /^https?:\/\//.test(location) || isAbsolute(location) ? location : resolve(baseDir, location),
    operations: [...new Set(operations as string[])],
    descriptions: descriptions as Record<string, string>,
  };
}

/** Parses and validates upstreams.yaml; relative spec paths resolve against baseDir. Throws an Error listing every problem. */
export function parseUpstreams(text: string, env: Record<string, string | undefined>, baseDir = process.cwd()): Upstream[] {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (error) {
    throw new Error(`upstreams.yaml: invalid YAML: ${(error as Error).message}`);
  }
  const list = isObject(doc) ? doc.upstreams : undefined;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('upstreams.yaml: "upstreams" must be a non empty list');
  }

  const problems: string[] = [];
  const seen = new Set<string>();
  const result: Upstream[] = [];

  list.forEach((entry: unknown, i) => {
    const at = `upstreams[${i}]`;
    if (!isObject(entry)) {
      problems.push(`${at} must be a mapping`);
      return;
    }
    const { name, url, auth, type: kind = 'mcp', openapi, tools } = entry;
    if (kind !== 'mcp' && kind !== 'rest') problems.push(`${at}.type must be mcp or rest`);
    let openapiConfig: OpenApiConfig | undefined;
    if (openapi !== undefined) {
      if (kind !== 'rest') {
        problems.push(`${at}.openapi is only allowed with type rest`);
      } else {
        openapiConfig = parseOpenApi(openapi, `${at}.openapi`, baseDir, problems);
      }
    }
    let toolsConfig: YamlToolConfig[] | undefined;
    if (tools !== undefined) {
      if (kind !== 'rest') {
        problems.push(`${at}.tools is only allowed with type rest`);
      } else {
        toolsConfig = parseYamlTools(tools, `${at}.tools`, problems);
      }
    }
    if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
      problems.push(`${at}.name must match ${NAME_PATTERN.source}`);
    } else if (seen.has(name)) {
      problems.push(`${at}.name: duplicate name "${name}"`);
    } else {
      seen.add(name);
    }
    if (!validUrl(url)) problems.push(`${at}.url must be an http or https URL`);
    if (!isObject(auth)) {
      problems.push(`${at}.auth must be a mapping`);
      return;
    }
    const { type, mode, secret_env: secretEnv, header } = auth;
    if (type !== 'bearer' && type !== 'basic' && type !== 'api_key') problems.push(`${at}.auth.type must be bearer, basic or api_key`);
    if (type === 'api_key') {
      if (typeof header !== 'string' || !HEADER_PATTERN.test(header) || RESERVED_KEY_HEADERS.has(header.toLowerCase())) {
        problems.push(`${at}.auth.header is required for type api_key and must be a header name other than ${[...RESERVED_KEY_HEADERS].join(', ')}`);
      }
    } else if (header !== undefined) {
      problems.push(`${at}.auth.header is only allowed with type api_key`);
    }
    if (mode !== 'shared' && mode !== 'per_user') problems.push(`${at}.auth.mode must be shared or per_user`);
    if (mode === 'shared') {
      if (typeof secretEnv !== 'string' || !ENV_PATTERN.test(secretEnv)) {
        problems.push(`${at}.auth.secret_env is required for mode shared and must be an environment variable name`);
      } else if (!env[secretEnv]?.trim()) {
        problems.push(`${at}.auth.secret_env: environment variable ${secretEnv} is not set`);
      }
    } else if (mode === 'per_user' && secretEnv !== undefined) {
      problems.push(`${at}.auth.secret_env is only allowed with mode shared`);
    }
    if (problems.length === 0) {
      const base = { type: type as UpstreamAuthType, ...(type === 'api_key' && { header: header as string }) };
      const authOut: UpstreamAuth = mode === 'shared' ? { ...base, mode, secretEnv: secretEnv as string } : { ...base, mode: 'per_user' };
      result.push({
        name: name as string,
        type: kind as UpstreamType,
        url: url as string,
        auth: authOut,
        ...(openapiConfig && { openapi: openapiConfig }),
        ...(toolsConfig && { tools: toolsConfig }),
      });
    }
  });

  if (problems.length > 0) throw new Error(`upstreams.yaml: ${problems.join('; ')}`);
  return result;
}
