import { type DatabaseEnv, loadDatabaseEnv } from '../database/database-env.js';

export interface GatewayEnv {
  port: number;
  issuer: string;
  encryptionKey: Buffer;
  jwtSigningKey: Buffer;
  loginLockMinutes: number;
  proxyBodyLimit: string;
  upstreamTimeoutMs: number;
  database: DatabaseEnv;
}

const REQUIRED = ['GATEWAY_ISSUER', 'GATEWAY_ENCRYPTION_KEY', 'GATEWAY_JWT_SIGNING_KEY'] as const;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const BODY_LIMIT = /^\d+(b|kb|mb)$/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function decodeKey(name: string, value: string, check: (bytes: number) => boolean, rule: string): Buffer {
  const trimmed = value.trim();
  const key = BASE64.test(trimmed) ? Buffer.from(trimmed, 'base64') : Buffer.alloc(0);
  if (!check(key.length)) throw new Error(`${name} must be base64 encoding ${rule}`);
  return key;
}

function parseIssuer(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`GATEWAY_ISSUER is not a valid URL: "${value}"`);
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('GATEWAY_ISSUER must be an https origin without path, query or fragment (http allowed only on localhost)');
  }
  return url.origin;
}

/** Reads and validates every gateway environment variable; throws on the first invalid group. */
export function loadGatewayEnv(source: Record<string, string | undefined> = process.env): GatewayEnv {
  const missing = REQUIRED.filter((key) => !source[key]?.trim());
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(', ')}`);

  const port = Number(source.PORT ?? 3010);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid PORT: "${source.PORT}"`);

  const loginLockMinutes = Number(source.LOGIN_LOCK_MINUTES ?? 15);
  if (!Number.isInteger(loginLockMinutes) || loginLockMinutes < 1) throw new Error(`Invalid LOGIN_LOCK_MINUTES: "${source.LOGIN_LOCK_MINUTES}"`);

  const proxyBodyLimit = source.PROXY_BODY_LIMIT?.trim() || '10mb';
  if (!BODY_LIMIT.test(proxyBodyLimit)) throw new Error(`Invalid PROXY_BODY_LIMIT: "${source.PROXY_BODY_LIMIT}" (expected a size like 10mb)`);

  const upstreamTimeoutMs = Number(source.UPSTREAM_TIMEOUT_MS ?? 30000);
  if (!Number.isInteger(upstreamTimeoutMs) || upstreamTimeoutMs < 1) throw new Error(`Invalid UPSTREAM_TIMEOUT_MS: "${source.UPSTREAM_TIMEOUT_MS}"`);

  return {
    port,
    issuer: parseIssuer(source.GATEWAY_ISSUER!),
    encryptionKey: decodeKey('GATEWAY_ENCRYPTION_KEY', source.GATEWAY_ENCRYPTION_KEY!, (n) => n === 32, 'exactly 32 bytes'),
    jwtSigningKey: decodeKey('GATEWAY_JWT_SIGNING_KEY', source.GATEWAY_JWT_SIGNING_KEY!, (n) => n >= 32, 'at least 32 bytes'),
    loginLockMinutes,
    proxyBodyLimit,
    upstreamTimeoutMs,
    database: loadDatabaseEnv(source),
  };
}
