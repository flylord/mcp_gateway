import { randomBytes } from 'node:crypto';
import type { GatewayConfig } from '../../src/config/load-config.js';
import type { UpstreamAuthMode, UpstreamAuthType, UpstreamType } from '../../src/config/upstreams.js';
import { seal } from '../../src/crypto/secret-box.js';
import { createDataSource } from '../../src/database/data-source.js';
import { loadDatabaseEnv } from '../../src/database/database-env.js';
import { runMigrations } from '../../src/database/migrations-runner.js';

export const testDatabase = process.env.DATABASE_TEST_URL;
export const describeDb = testDatabase ? describe : describe.skip;

export interface UpstreamSeed {
  name: string;
  url?: string;
  type?: UpstreamType;
  auth_type?: UpstreamAuthType;
  auth_mode?: UpstreamAuthMode;
  auth_header?: string;
  secret?: string;
  rest_config?: object;
}

/** Gateway config on the test database, with migrations applied and the upstreams table replaced by the given seeds. */
export async function testConfig(issuer: string, upstreams: (string | UpstreamSeed)[] = [], urls: Record<string, string> = {}): Promise<GatewayConfig> {
  const database = loadDatabaseEnv(process.env, 'DATABASE_TEST_URL');
  await runMigrations(database);
  const encryptionKey = randomBytes(32);
  const db = createDataSource(database);
  await db.initialize();
  try {
    await db.query('DELETE FROM upstreams');
    for (const item of upstreams) {
      const seed = typeof item === 'string' ? { name: item } : item;
      await db.query(
        'INSERT INTO upstreams (name, type, url, auth_type, auth_header, auth_mode, secret, rest_config) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          seed.name,
          seed.type ?? 'mcp',
          seed.url ?? urls[seed.name] ?? 'http://localhost:1/mcp',
          seed.auth_type ?? 'bearer',
          seed.auth_header ?? null,
          seed.auth_mode ?? 'per_user',
          seed.secret === undefined ? null : seal(encryptionKey, Buffer.from(seed.secret, 'utf8')),
          seed.rest_config === undefined ? null : JSON.stringify(seed.rest_config),
        ],
      );
    }
  } finally {
    await db.destroy();
  }
  return {
    env: {
      port: 0,
      issuer,
      encryptionKey,
      jwtSigningKey: randomBytes(32),
      loginLockMinutes: 15,
      proxyBodyLimit: '10mb',
      upstreamTimeoutMs: 30000,
      database,
    },
  };
}
