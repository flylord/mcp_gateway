import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ACTIVATION_TTL_MS, ActivationLinks } from '../src/auth/activation-links.js';
import { LoginService } from '../src/auth/login-service.js';
import { hashPassword } from '../src/auth/password.js';
import { totpCode } from '../src/auth/totp.js';
import { seal } from '../src/crypto/secret-box.js';
import { createDataSource } from '../src/database/data-source.js';
import { loadDatabaseEnv } from '../src/database/database-env.js';
import { describeDb, testConfig, resetUsers } from './support/test-config.js';

const issuer = 'http://localhost:3010';
const PASSWORD = 'a long new passphrase';

describeDb('ActivationLinks', () => {
  let db: DataSource;
  const key = randomBytes(32);
  let now = Date.now();
  const links = () => new ActivationLinks(db, { encryptionKey: key, issuer, now: () => now });

  beforeAll(async () => {
    await testConfig(issuer);
    db = createDataSource(loadDatabaseEnv(process.env, 'DATABASE_TEST_URL'));
    await db.initialize();
  });

  beforeEach(async () => {
    now = Date.now();
    await resetUsers(db);
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await db?.destroy();
  });

  async function newUser(options: { password?: string; totp?: boolean } = {}): Promise<number> {
    const hash = options.password === undefined ? null : await hashPassword(options.password);
    const totp = options.totp ? seal(key, randomBytes(20)) : null;
    const result = await db.query('INSERT INTO users (username, password_hash, totp_secret, must_change_password) VALUES (?, ?, ?, 1)', [
      'ana@example.com',
      hash,
      totp,
    ]);
    return Number(result.insertId);
  }

  function tokenOf(url: string): string {
    return url.slice(`${issuer}/activate/`.length);
  }

  it('issue returns <issuer>/activate/<43 char base64url> and stores only the sha256', async () => {
    const id = await newUser();
    const url = await links().issue(id);
    expect(url).toMatch(/^http:\/\/localhost:3010\/activate\/[A-Za-z0-9_-]{43}$/);
    const rows = await db.query('SELECT token_hash FROM user_activations WHERE user_id = ?', [id]);
    expect(rows[0].token_hash).toBe(createHash('sha256').update(tokenOf(url)).digest('hex'));
  });

  it('issue twice: first token opens as undefined, second opens', async () => {
    const id = await newUser();
    const first = tokenOf(await links().issue(id));
    const second = tokenOf(await links().issue(id));
    await expect(links().open(first)).resolves.toBeUndefined();
    await expect(links().open(second)).resolves.toMatchObject({ userId: id, username: 'ana@example.com' });
  });

  it('open after 72 h returns undefined', async () => {
    const token = tokenOf(await links().issue(await newUser()));
    now += ACTIVATION_TTL_MS + 1000;
    await expect(links().open(token)).resolves.toBeUndefined();
  });

  it('open twice returns the same totpSecret', async () => {
    const token = tokenOf(await links().issue(await newUser()));
    const first = await links().open(token);
    const second = await links().open(token);
    expect(first?.needsPassword).toBe(true);
    expect(first?.needsTotp).toBe(true);
    expect(first?.totpSecret).toHaveLength(20);
    expect(second?.totpSecret?.equals(first!.totpSecret!)).toBe(true);
  });

  it('user with password but NULL totp: needsPassword false, needsTotp true', async () => {
    const token = tokenOf(await links().issue(await newUser({ password: 'old password' })));
    await expect(links().open(token)).resolves.toMatchObject({ needsPassword: false, needsTotp: true });
  });

  it('complete with wrong code: ok false, users row unchanged, token still opens', async () => {
    const id = await newUser();
    const token = tokenOf(await links().issue(id));
    await links().open(token);
    const result = await links().complete(token, { password: PASSWORD, confirm: PASSWORD, code: '000000' });
    expect(result.ok).toBe(false);
    const rows = await db.query('SELECT password_hash, totp_secret FROM users WHERE id = ?', [id]);
    expect(rows[0]).toEqual({ password_hash: null, totp_secret: null });
    await expect(links().open(token)).resolves.toBeDefined();
  });

  it('complete with short password: error mentions 8 characters', async () => {
    const token = tokenOf(await links().issue(await newUser()));
    const secret = (await links().open(token))!.totpSecret!;
    const result = await links().complete(token, { password: 'short', confirm: 'short', code: totpCode(secret, now) });
    expect(result).toEqual({ ok: false, error: expect.stringContaining('8 characters') });
  });

  it('complete success: login authenticates with new password and current code; token then opens as undefined', async () => {
    const id = await newUser();
    await db.query('UPDATE users SET failed_logins = 3 WHERE id = ?', [id]);
    const token = tokenOf(await links().issue(id));
    const secret = (await links().open(token))!.totpSecret!;
    const result = await links().complete(token, { password: PASSWORD, confirm: PASSWORD, code: totpCode(secret, now) });
    expect(result).toEqual({ ok: true, username: 'ana@example.com' });
    const login = new LoginService(db, { encryptionKey: key, lockMinutes: 15 });
    await expect(login.authenticate('ana@example.com', PASSWORD, totpCode(secret, Date.now()))).resolves.toMatchObject({
      ok: true,
      mustChangePassword: false,
    });
    await expect(links().open(token)).resolves.toBeUndefined();
    await expect(links().complete(token, { password: PASSWORD, confirm: PASSWORD, code: totpCode(secret, now) })).resolves.toEqual({
      ok: false,
      error: 'This link is no longer valid. Ask your administrator for a new one.',
    });
  });

  it('complete for a password only reset keeps the TOTP secret', async () => {
    const id = await newUser({ totp: true });
    const before = (await db.query('SELECT totp_secret FROM users WHERE id = ?', [id]))[0].totp_secret;
    const token = tokenOf(await links().issue(id));
    expect((await links().open(token))?.needsTotp).toBe(false);
    await expect(links().complete(token, { password: PASSWORD, confirm: PASSWORD, code: '' })).resolves.toMatchObject({ ok: true });
    const after = (await db.query('SELECT totp_secret FROM users WHERE id = ?', [id]))[0].totp_secret;
    expect(after.equals(before)).toBe(true);
  });

  it('a link for a user with nothing to set opens as undefined and does not unlock', async () => {
    const id = await newUser({ password: 'old password', totp: true });
    await db.query('UPDATE users SET failed_logins = 5, locked_until = NOW(3) + INTERVAL 1 HOUR WHERE id = ?', [id]);
    const token = tokenOf(await links().issue(id));
    await expect(links().open(token)).resolves.toBeUndefined();
    await expect(links().complete(token, { password: '', confirm: '', code: '' })).resolves.toMatchObject({ ok: false });
    expect((await db.query('SELECT failed_logins FROM users WHERE id = ?', [id]))[0].failed_logins).toBe(5);
  });

  it('a disabled user cannot open the link', async () => {
    const id = await newUser();
    await db.query('UPDATE users SET disabled = 1 WHERE id = ?', [id]);
    await expect(links().open(tokenOf(await links().issue(id)))).resolves.toBeUndefined();
  });

  it('two concurrent first opens return the same totpSecret', async () => {
    const token = tokenOf(await links().issue(await newUser()));
    const [a, b] = await Promise.all([links().open(token), links().open(token)]);
    const stored = await links().open(token);
    expect(a?.totpSecret?.equals(stored!.totpSecret!)).toBe(true);
    expect(b?.totpSecret?.equals(stored!.totpSecret!)).toBe(true);
  });
});
