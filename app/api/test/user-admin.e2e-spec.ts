import { randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { verifyPassword } from '../src/auth/password.js';
import { base32Decode } from '../src/auth/totp.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { open } from '../src/crypto/secret-box.js';
import { loadDatabaseEnv } from '../src/database/database-env.js';
import { createDataSource } from '../src/database/data-source.js';
import { runMigrations } from '../src/database/migrations-runner.js';

const testDatabase = process.env.DATABASE_TEST_NAME;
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
    const env = loadDatabaseEnv(process.env, testDatabase);
    await runMigrations(env);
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

  it('creates a user with an argon2id password and an encrypted TOTP secret', async () => {
    const created = await admin.createUser('alice');
    const row = await user('alice');
    expect(await verifyPassword(row.password_hash, created.password)).toBe(true);
    const secret = new URL(created.totpUri).searchParams.get('secret')!;
    expect(open(key, row.totp_secret).equals(base32Decode(secret))).toBe(true);
    await expect(admin.createUser('alice')).rejects.toThrow('already exists');
  });

  it('rejects invalid usernames and unknown users', async () => {
    await expect(admin.createUser('Bad Name')).rejects.toThrow('Invalid username');
    await expect(admin.unlock('nobody')).rejects.toThrow('User not found: nobody');
  });

  it('resets password and TOTP', async () => {
    const created = await admin.createUser('alice');
    const before = await user('alice');
    const password = await admin.resetPassword('alice');
    const uri = await admin.resetTotp('alice');
    const after = await user('alice');
    expect(password).not.toBe(created.password);
    expect(await verifyPassword(after.password_hash, password)).toBe(true);
    expect(uri).not.toBe(created.totpUri);
    expect(after.totp_secret.equals(before.totp_secret)).toBe(false);
  });

  it('unlocks a locked user', async () => {
    await admin.createUser('alice');
    await db.query("UPDATE users SET failed_logins = 5, locked_until = NOW(3) + INTERVAL 1 HOUR WHERE username = 'alice'");
    await admin.unlock('alice');
    const row = await user('alice');
    expect(row.failed_logins).toBe(0);
    expect(row.locked_until).toBeNull();
  });

  it('disables and enables a user, revoking tokens on disable', async () => {
    await admin.createUser('alice');
    const { id } = await user('alice');
    await seedRefreshToken(id, 'a');
    await admin.disable('alice');
    expect((await user('alice')).disabled).toBe(1);
    const [token] = await db.query('SELECT revoked_at FROM refresh_tokens');
    expect(token.revoked_at).not.toBeNull();
    await admin.enable('alice');
    expect((await user('alice')).disabled).toBe(0);
  });

  it('grants and revokes known upstreams only', async () => {
    await admin.createUser('alice');
    await admin.grant('alice', 'b2b');
    await admin.grant('alice', 'b2b');
    await admin.grant('alice', 'ponude');
    await expect(admin.grant('alice', 'nope')).rejects.toThrow('Unknown upstream: nope');
    expect((await admin.list())[0]!.upstreams).toEqual(['b2b', 'ponude']);
    expect(await admin.revoke('alice', 'b2b')).toBe(true);
    expect(await admin.revoke('alice', 'b2b')).toBe(false);
    expect((await admin.list())[0]!.upstreams).toEqual(['ponude']);
  });

  it('lists users with status', async () => {
    await admin.createUser('bob');
    await admin.createUser('alice');
    await db.query("UPDATE users SET locked_until = NOW(3) + INTERVAL 1 HOUR WHERE username = 'bob'");
    const list = await admin.list();
    expect(list.map((u) => [u.username, u.disabled, u.locked])).toEqual([
      ['alice', false, false],
      ['bob', false, true],
    ]);
  });

  it('revokes all tokens, for everyone or one user', async () => {
    await admin.createUser('alice');
    await admin.createUser('bob');
    const alice = await user('alice');
    const bob = await user('bob');
    await seedRefreshToken(alice.id, 'a');
    await seedRefreshToken(bob.id, 'b');
    expect(await admin.revokeAllTokens('alice')).toBe(1);
    expect(await admin.revokeAllTokens('alice')).toBe(0);
    expect(await admin.revokeAllTokens()).toBe(1);
  });

  it('creates an admin and toggles the admin flag', async () => {
    await admin.createUser('boss', true);
    expect((await admin.list()).find((u) => u.username === 'boss')!.admin).toBe(true);
    await admin.setAdmin('boss', false);
    expect((await admin.list()).find((u) => u.username === 'boss')!.admin).toBe(false);
  });
});
