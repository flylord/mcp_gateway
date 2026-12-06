import { parse } from 'yaml';

export type UpstreamAuthType = 'bearer' | 'basic';
export type UpstreamAuthMode = 'shared' | 'per_user';
export type UpstreamType = 'mcp' | 'rest';

export type UpstreamAuth = { type: UpstreamAuthType; mode: 'shared'; secretEnv: string } | { type: UpstreamAuthType; mode: 'per_user' };

export interface Upstream {
  name: string;
  type: UpstreamType;
  url: string;
  auth: UpstreamAuth;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ENV_PATTERN = /^[A-Z_][A-Z0-9_]*$/;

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

/** Parses and validates upstreams.yaml; throws an Error listing every problem. */
export function parseUpstreams(text: string, env: Record<string, string | undefined>): Upstream[] {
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
    const { name, url, auth, type: kind = 'mcp' } = entry;
    if (kind !== 'mcp' && kind !== 'rest') problems.push(`${at}.type must be mcp or rest`);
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
    const { type, mode, secret_env: secretEnv } = auth;
    if (type !== 'bearer' && type !== 'basic') problems.push(`${at}.auth.type must be bearer or basic`);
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
      const authOut: UpstreamAuth =
        mode === 'shared' ? { type: type as UpstreamAuthType, mode, secretEnv: secretEnv as string } : { type: type as UpstreamAuthType, mode: 'per_user' };
      result.push({ name: name as string, type: kind as UpstreamType, url: url as string, auth: authOut });
    }
  });

  if (problems.length > 0) throw new Error(`upstreams.yaml: ${problems.join('; ')}`);
  return result;
}
