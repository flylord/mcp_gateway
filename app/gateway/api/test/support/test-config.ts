import { randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';
import type { GatewayConfig } from '../../src/config/load-config.js';
import type { UpstreamAuthType, UpstreamType } from '../../src/config/upstreams.js';
import { seal } from '../../src/crypto/secret-box.js';
import { createDataSource } from '../../src/database/data-source.js';
import { loadDatabaseEnv } from '../../src/database/database-env.js';
import { migrateTestDatabase } from './schema.js';

export const testDatabase = process.env.DATABASE_TEST_URL;
export const describeDb = testDatabase ? describe : describe.skip;

/** Placeholder user that owns every seeded upstream until a test hands it to another user. */
export const UPSTREAM_OWNER = 'upstream-owner@example.test';

async function ownerId(db: Pick<DataSource, 'query'>): Promise<number> {
  await db.query('INSERT IGNORE INTO users (username, password_hash, must_change_password, totp_secret) VALUES (?, NULL, 0, NULL)', [UPSTREAM_OWNER]);
  return (await db.query('SELECT id FROM users WHERE username = ?', [UPSTREAM_OWNER]))[0].id;
}

/** Deletes every user except the placeholder owner, which takes back all upstreams first. */
export async function resetUsers(db: Pick<DataSource, 'query'>): Promise<void> {
  const owner = await ownerId(db);
  await db.query('UPDATE upstreams SET owner_id = ?', [owner]);
  await db.query('DELETE FROM users WHERE id <> ?', [owner]);
}

export async function giveUpstream(db: Pick<DataSource, 'query'>, username: string, upstream: string): Promise<void> {
  await db.query('UPDATE upstreams SET owner_id = (SELECT id FROM users WHERE username = ?) WHERE name = ?', [username, upstream]);
}

export async function takeUpstream(db: Pick<DataSource, 'query'>, upstream: string): Promise<void> {
  await db.query('UPDATE upstreams SET owner_id = ? WHERE name = ?', [await ownerId(db), upstream]);
}

export interface UpstreamSeed {
  name: string;
  url?: string;
  type?: UpstreamType;
  auth_type?: UpstreamAuthType;
  auth_header?: string;
  secret?: string;
  rest_config?: object;
}

/** Gateway config on the test database, with the admin app's migrations applied and the upstreams table replaced by the given seeds. */
export async function testConfig(issuer: string, upstreams: (string | UpstreamSeed)[] = [], urls: Record<string, string> = {}): Promise<GatewayConfig> {
  const database = loadDatabaseEnv(process.env, 'DATABASE_TEST_URL');
  await migrateTestDatabase();
  const encryptionKey = randomBytes(32);
  const db = createDataSource(database);
  await db.initialize();
  try {
    await db.query('DELETE FROM upstreams');
    const owner = await ownerId(db);
    for (const item of upstreams) {
      const seed = typeof item === 'string' ? { name: item } : item;
      await db.query(
        'INSERT INTO upstreams (name, owner_id, type, url, auth_type, auth_header, secret, rest_config) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          seed.name,
          owner,
          seed.type ?? 'mcp',
          seed.url ?? urls[seed.name] ?? 'http://localhost:1/mcp',
          seed.auth_type ?? 'bearer',
          seed.auth_header ?? null,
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
