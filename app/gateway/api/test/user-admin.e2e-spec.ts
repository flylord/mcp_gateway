import { randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { UserAdmin } from '../src/cli/user-admin.js';
import { loadDatabaseEnv } from '../src/database/database-env.js';
import { createDataSource } from '../src/database/data-source.js';
import { migrateTestDatabase } from './support/schema.js';
import { readyUser } from './support/ready-user.js';

const testDatabase = process.env.DATABASE_TEST_URL;
const describeDb = testDatabase ? describe : describe.skip;

describeDb('UserAdmin on MariaDB', () => {
  const key = randomBytes(32);
  let db: DataSource;
  let admin: UserAdmin;

  async function user(username: string) {
    const rows = await db.query('SELECT * FROM users WHERE username = ?', [username]);
    return rows[0];
  }

  async function seedRefreshToken(userId: number, hash: string): Promise<void> {
    await db.query(
      `INSERT INTO refresh_tokens (token_hash, family_id, user_id, client_id, resource, expires_at)
       VALUES (?, ?, ?, 'c', 'r', NOW(3) + INTERVAL 1 DAY)`,
      [hash.padEnd(64, '0'), hash.padEnd(36, '0'), userId],
    );
  }

  beforeAll(async () => {
    const env = loadDatabaseEnv(process.env, 'DATABASE_TEST_URL');
    await migrateTestDatabase();
    db = createDataSource(env);
    await db.initialize();
    admin = new UserAdmin(db, { encryptionKey: key, issuer: 'https://gw.example.com' });
    await db.query('DELETE FROM upstreams');
    await db.query(`INSERT INTO upstreams (name, url, auth_type, auth_mode) VALUES ('b2b', 'http://localhost/mcp', 'bearer', 'per_user'), ('ponude', 'http://localhost/mcp', 'bearer', 'per_user')`);
  });

  beforeEach(async () => {
    await db.query('DELETE FROM users');
  });

  afterAll(async () => {
    await db.query('DELETE FROM users');
    await db.destroy();
  });

  it('creates a user awaiting activation and returns a link', async () => {
    const created = await admin.createUser(' Alice@Example.com ');
    expect(created.username).toBe('alice@example.com');
    expect(created.link).toMatch(/^https:\/\/gw\.example\.com\/activate\/[A-Za-z0-9_-]{43}$/);
    const row = await user('alice@example.com');
    expect(row.password_hash).toBeNull();
    expect(row.totp_secret).toBeNull();
    const [link] = await db.query('SELECT user_id FROM user_activations');
    expect(link.user_id).toBe(row.id);
    await expect(admin.createUser('alice@example.com')).rejects.toThrow('already exists');
  });

  it('rejects invalid usernames and unknown users', async () => {
    await expect(admin.createUser('not-an-email')).rejects.toThrow('Invalid username');
    await expect(admin.unlock('nobody')).rejects.toThrow('User not found: nobody');
  });

  it('reset password and TOTP clear the column, revoke tokens and issue a new link', async () => {
    await readyUser(admin, 'alice@example.com', 'a long secret pass');
    const { id } = await user('alice@example.com');
    await seedRefreshToken(id, 'r');
    const first = await admin.resetPassword('alice@example.com');
    expect((await user('alice@example.com')).password_hash).toBeNull();
    expect((await user('alice@example.com')).totp_secret).not.toBeNull();
    const [token] = await db.query('SELECT revoked_at FROM refresh_tokens');
    expect(token.revoked_at).not.toBeNull();
    const second = await admin.resetTotp('alice@example.com');
    expect((await user('alice@example.com')).totp_secret).toBeNull();
    expect(second).not.toBe(first);
    expect(await db.query('SELECT user_id FROM user_activations')).toHaveLength(1);
  });

  it('unlocks a locked user', async () => {
    await readyUser(admin, 'alice@example.com');
    await db.query("UPDATE users SET failed_logins = 5, locked_until = NOW(3) + INTERVAL 1 HOUR WHERE username = 'alice@example.com'");
    await admin.unlock('alice@example.com');
    const row = await user('alice@example.com');
    expect(row.failed_logins).toBe(0);
    expect(row.locked_until).toBeNull();
  });

  it('disables and enables a user, revoking tokens on disable', async () => {
    await readyUser(admin, 'alice@example.com');
    const { id } = await user('alice@example.com');
    await seedRefreshToken(id, 'a');
    await admin.disable('alice@example.com');
    expect((await user('alice@example.com')).disabled).toBe(1);
    const [token] = await db.query('SELECT revoked_at FROM refresh_tokens');
    expect(token.revoked_at).not.toBeNull();
    await admin.enable('alice@example.com');
    expect((await user('alice@example.com')).disabled).toBe(0);
  });

  it('grants and revokes known upstreams only', async () => {
    await admin.createUser('alice@example.com');
    await admin.grant('alice@example.com', 'b2b');
    await admin.grant('alice@example.com', 'b2b');
    await admin.grant('alice@example.com', 'ponude');
    await expect(admin.grant('alice@example.com', 'nope')).rejects.toThrow('Unknown upstream: nope');
    expect((await admin.list())[0]!.upstreams).toEqual(['b2b', 'ponude']);
    expect(await admin.revoke('alice@example.com', 'b2b')).toBe(true);
    expect(await admin.revoke('alice@example.com', 'b2b')).toBe(false);
    expect((await admin.list())[0]!.upstreams).toEqual(['ponude']);
  });

  it('lists users with status', async () => {
    await admin.createUser('bob@example.com');
    await admin.createUser('alice@example.com');
    await db.query("UPDATE users SET locked_until = NOW(3) + INTERVAL 1 HOUR WHERE username = 'bob@example.com'");
    const list = await admin.list();
    expect(list.map((u) => [u.username, u.disabled, u.locked])).toEqual([
      ['alice@example.com', false, false],
      ['bob@example.com', false, true],
    ]);
  });

  it('revokes all tokens, for everyone or one user', async () => {
    await admin.createUser('alice@example.com');
    await admin.createUser('bob@example.com');
    const alice = await user('alice@example.com');
    const bob = await user('bob@example.com');
    await seedRefreshToken(alice.id, 'a');
    await seedRefreshToken(bob.id, 'b');
    expect(await admin.revokeAllTokens('alice@example.com')).toBe(1);
    expect(await admin.revokeAllTokens('alice@example.com')).toBe(0);
    expect(await admin.revokeAllTokens()).toBe(1);
  });

  it('creates plain users only', async () => {
    await admin.createUser('carol@example.com');
    expect((await admin.list()).find((u) => u.username === 'carol@example.com')!.admin).toBe(false);
  });
});
