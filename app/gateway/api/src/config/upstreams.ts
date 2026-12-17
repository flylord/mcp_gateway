import { parseYamlTools, type YamlToolConfig } from '../rest/yaml-tools.js';

export type UpstreamAuthType = 'bearer' | 'basic' | 'api_key';
export type UpstreamAuthMode = 'shared' | 'per_user';
export type UpstreamType = 'mcp' | 'rest';

/** `header` is the header name for type api_key. */
export interface UpstreamAuth {
  type: UpstreamAuthType;
  header?: string;
  mode: UpstreamAuthMode;
}

/** OpenAPI source of a rest upstream: spec URL or inline spec, allowed operationIds, optional description overrides. */
export interface OpenApiConfig {
  spec: string | Record<string, unknown>;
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
  updatedAt: Date;
}

export interface UpstreamRow {
  name: string;
  type: string;
  url: string;
  auth_type: string;
  auth_header: string | null;
  auth_mode: string;
  rest_config: string | object | null;
  updated_at: Date;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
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

function parseOpenApi(value: unknown, at: string, problems: string[]): OpenApiConfig | undefined {
  if (!isObject(value)) {
    problems.push(`${at} must be a mapping`);
    return undefined;
  }
  const { spec, operations, descriptions = {} } = value;
  const before = problems.length;
  if (!(typeof spec === 'string' && /^https?:\/\/\S+$/.test(spec.trim())) && !isObject(spec)) {
    problems.push(`${at}.spec must be an http(s) URL or an inline spec`);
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
  return {
    spec: typeof spec === 'string' ? spec.trim() : (spec as Record<string, unknown>),
    operations: [...new Set(operations as string[])],
    descriptions: descriptions as Record<string, string>,
  };
}

/** Validates the openapi and tools blocks of a rest upstream. */
export function parseRestConfig(value: unknown, at: string, problems: string[]): { openapi?: OpenApiConfig; tools?: YamlToolConfig[] } {
  if (!isObject(value)) {
    problems.push(`${at} must be a mapping`);
    return {};
  }
  const result: { openapi?: OpenApiConfig; tools?: YamlToolConfig[] } = {};
  if (value.openapi !== undefined) {
    const openapi = parseOpenApi(value.openapi, `${at}.openapi`, problems);
    if (openapi) result.openapi = openapi;
  }
  if (value.tools !== undefined) {
    const tools = parseYamlTools(value.tools, `${at}.tools`, problems);
    if (tools) result.tools = tools;
  }
  return result;
}

/** Parses one row of the upstreams table; throws an Error listing every problem. */
export function parseUpstreamRow(row: UpstreamRow): Upstream {
  const problems: string[] = [];
  const at = `upstream ${JSON.stringify(row.name)}`;
  if (!NAME_PATTERN.test(row.name)) problems.push(`${at}: name must match ${NAME_PATTERN.source}`);
  if (row.type !== 'mcp' && row.type !== 'rest') problems.push(`${at}: type must be mcp or rest`);
  if (!validUrl(row.url)) problems.push(`${at}: url must be an http or https URL`);
  const authType = row.auth_type;
  if (authType !== 'bearer' && authType !== 'basic' && authType !== 'api_key') problems.push(`${at}: auth_type must be bearer, basic or api_key`);
  const header = row.auth_header ?? undefined;
  if (authType === 'api_key') {
    if (header === undefined || !HEADER_PATTERN.test(header) || RESERVED_KEY_HEADERS.has(header.toLowerCase())) {
      problems.push(`${at}: auth_header is required for api_key and must be a header name other than ${[...RESERVED_KEY_HEADERS].join(', ')}`);
    }
  } else if (header !== undefined) {
    problems.push(`${at}: auth_header is only allowed with api_key`);
  }
  if (row.auth_mode !== 'shared' && row.auth_mode !== 'per_user') problems.push(`${at}: auth_mode must be shared or per_user`);

  let rest: { openapi?: OpenApiConfig; tools?: YamlToolConfig[] } = {};
  if (row.rest_config !== null) {
    if (row.type !== 'rest') {
      problems.push(`${at}: rest_config is only allowed with type rest`);
    } else {
      let value: unknown = row.rest_config;
      if (typeof value === 'string') {
        try {
          value = JSON.parse(value);
        } catch {
          problems.push(`${at}: rest_config is not valid JSON`);
          value = undefined;
        }
      }
      if (value !== undefined) rest = parseRestConfig(value, `${at}: rest_config`, problems);
    }
  }
  if (problems.length > 0) throw new Error(problems.join('; '));
  return {
    name: row.name,
    type: row.type as UpstreamType,
    url: row.url,
    auth: { type: authType as UpstreamAuthType, ...(authType === 'api_key' && { header }), mode: row.auth_mode as UpstreamAuthMode },
    ...(rest.openapi && { openapi: rest.openapi }),
    ...(rest.tools && { tools: rest.tools }),
    updatedAt: row.updated_at,
  };
}
