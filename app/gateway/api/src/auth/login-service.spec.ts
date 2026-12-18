import { randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { seal } from '../crypto/secret-box.js';
import { LoginService } from './login-service.js';
import { hashPassword } from './password.js';

describe('LoginService with a TOTP secret sealed under another key', () => {
  it('refuses the login, counts the failure and logs one line naming the user and the key', async () => {
    const row = {
      id: 3,
      username: 'ana@example.com',
      password_hash: await hashPassword('correct password'),
      must_change_password: 0,
      totp_secret: seal(randomBytes(32), Buffer.from('secret')),
      disabled: 0,
      locked: 0,
    };
    const queries: string[] = [];
    const db = { query: async (sql: string) => (queries.push(sql), sql.trim().startsWith('SELECT') ? [row] : []) } as unknown as DataSource;
    const errors: string[] = [];
    const service = new LoginService(db, { encryptionKey: randomBytes(32), lockMinutes: 15 }, { error: (m: string) => errors.push(m) });

    await expect(service.authenticate(row.username, 'correct password', '123456')).resolves.toEqual({ ok: false });

    expect(queries.some((q) => q.includes('failed_logins = failed_logins + 1') || q.includes('failed_logins'))).toBe(true);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('user 3 (ana@example.com)');
    expect(errors[0]).toContain('GATEWAY_ENCRYPTION_KEY');
    expect(errors[0]).not.toContain('\n');
  });
});

describe('LoginService for a user awaiting activation', () => {
  it('authenticate refuses a user with NULL password_hash and counts no failure', async () => {
    const row = { id: 4, username: 'new@example.com', password_hash: null, must_change_password: 0, totp_secret: null, disabled: 0, locked: 0 };
    const queries: string[] = [];
    const db = { query: async (sql: string) => (queries.push(sql), sql.trim().startsWith('SELECT') ? [row] : []) } as unknown as DataSource;
    const service = new LoginService(db, { encryptionKey: randomBytes(32), lockMinutes: 15 });

    await expect(service.authenticate(row.username, '', '123456')).resolves.toEqual({ ok: false });

    expect(queries.filter((q) => q.includes('failed_logins'))).toHaveLength(0);
  });
});
