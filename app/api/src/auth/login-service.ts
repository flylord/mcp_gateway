import type { DataSource } from 'typeorm';
import { open } from '../crypto/secret-box.js';
import { hashPassword, verifyPassword } from './password.js';
import { verifyTotp } from './totp.js';

export const MAX_FAILED_LOGINS = 5;
export const MIN_PASSWORD_LENGTH = 12;

export type LoginResult = { ok: true; user: { id: number; username: string }; mustChangePassword: boolean } | { ok: false };

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  must_change_password: number;
  totp_secret: Buffer | null;
  disabled: number;
  locked: number;
}

/** Password plus TOTP check with failure counting and lockout on the users table. */
export class LoginService {
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly db: DataSource,
    private readonly options: { encryptionKey: Buffer; lockMinutes: number; now?: () => number },
  ) {
    this.dummyHash = hashPassword('dummy password for timing');
  }

  async authenticate(username: string, password: string, totp: string): Promise<LoginResult> {
    const rows: UserRow[] = await this.db.query(
      `SELECT id, username, password_hash, must_change_password, totp_secret, disabled,
              (locked_until IS NOT NULL AND locked_until > NOW(3)) AS locked
       FROM users WHERE username = ?`,
      [username],
    );
    const row = rows[0];
    if (row === undefined) {
      await verifyPassword(await this.dummyHash, password);
      return { ok: false };
    }
    if (Number(row.disabled) === 1 || Number(row.locked) === 1) return { ok: false };
    const passwordOk = await verifyPassword(row.password_hash, password);
    const totpOk = row.totp_secret !== null && verifyTotp(open(this.options.encryptionKey, row.totp_secret), totp, (this.options.now ?? Date.now)());
    if (!passwordOk || !totpOk) {
      await this.recordFailure(row.id);
      return { ok: false };
    }
    await this.db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [row.id]);
    return { ok: true, user: { id: row.id, username: row.username }, mustChangePassword: Number(row.must_change_password) === 1 };
  }

  /** Returns an error message, or undefined once the password is changed. */
  async changePassword(userId: number, newPassword: string, confirmation: string): Promise<string | undefined> {
    if (newPassword.length < MIN_PASSWORD_LENGTH) return `The new password must have at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (newPassword !== confirmation) return 'The two passwords do not match.';
    const rows: { password_hash: string }[] = await this.db.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
    if (rows[0] === undefined) return 'User not found.';
    if (await verifyPassword(rows[0].password_hash, newPassword)) return 'The new password must differ from the temporary one.';
    await this.db.query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await hashPassword(newPassword), userId]);
    return undefined;
  }

  private async recordFailure(userId: number): Promise<void> {
    await this.db.query(
      `UPDATE users SET
         failed_logins = IF(locked_until IS NOT NULL AND locked_until <= NOW(3), 0, failed_logins) + 1,
         locked_until = IF(failed_logins >= ?, NOW(3) + INTERVAL ? MINUTE, NULL)
       WHERE id = ?`,
      [MAX_FAILED_LOGINS, this.options.lockMinutes, userId],
    );
  }
}
