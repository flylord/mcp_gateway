import { randomBytes } from 'node:crypto';
import type { GatewayConfig } from '../../src/config/load-config.js';
import type { Upstream } from '../../src/config/upstreams.js';
import { loadDatabaseEnv } from '../../src/database/database-env.js';
import { runMigrations } from '../../src/database/migrations-runner.js';

export const testDatabase = process.env.DATABASE_TEST_NAME;
export const describeDb = testDatabase ? describe : describe.skip;

/** Gateway config on the test database, with migrations applied. */
export async function testConfig(issuer: string, upstreams: string[] = [], urls: Record<string, string> = {}): Promise<GatewayConfig> {
  const database = loadDatabaseEnv(process.env, testDatabase);
  await runMigrations(database);
  return {
    env: {
      port: 0,
      issuer,
      encryptionKey: randomBytes(32),
      jwtSigningKey: randomBytes(32),
      loginLockMinutes: 15,
      proxyBodyLimit: '10mb',
      upstreamTimeoutMs: 30000,
      database,
    },
    upstreams: upstreams.map((name): Upstream => ({ name, type: 'mcp', url: urls[name] ?? 'http://localhost:1/mcp', auth: { type: 'bearer', mode: 'per_user' } }) as Upstream),
  };
}
