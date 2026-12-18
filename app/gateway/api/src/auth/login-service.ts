import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { open } from '../crypto/secret-box.js';
import { hashPassword, verifyPassword } from './password.js';
import { verifyTotp } from './totp.js';

export const MAX_FAILED_LOGINS = 5;
export const MIN_PASSWORD_LENGTH = 8;

export type LoginResult = { ok: true; user: { id: number; username: string }; mustChangePassword: boolean } | { ok: false };

interface UserRow {
  id: number;
  username: string;
  password_hash: string | null;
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
    private readonly logger: Pick<Logger, 'error'> = new Logger(LoginService.name),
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
    if (row === undefined || row.password_hash === null) {
      await verifyPassword(await this.dummyHash, password);
      return { ok: false };
    }
    if (Number(row.disabled) === 1 || Number(row.locked) === 1) return { ok: false };
    const passwordOk = await verifyPassword(row.password_hash, password);
    const totpOk = row.totp_secret !== null && this.totpMatches(row, row.totp_secret, totp);
    if (!passwordOk || !totpOk) {
      await this.recordFailure(row.id);
      return { ok: false };
    }
    await this.db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [row.id]);
    return { ok: true, user: { id: row.id, username: row.username }, mustChangePassword: Number(row.must_change_password) === 1 };
  }

  private totpMatches(row: UserRow, sealed: Buffer, totp: string): boolean {
    let secret: Buffer;
    try {
      secret = open(this.options.encryptionKey, sealed);
    } catch (error) {
      this.logger.error(
        `Login refused for user ${row.id} (${row.username}): TOTP secret cannot be decrypted (${(error as Error).message}). ` +
          'Make GATEWAY_ENCRYPTION_KEY match the admin app, or reset this user\'s TOTP.',
      );
      return false;
    }
    return verifyTotp(secret, totp, (this.options.now ?? Date.now)());
  }

  /** Returns an error message, or undefined once the password is changed. */
  async changePassword(userId: number, newPassword: string, confirmation: string): Promise<string | undefined> {
    if (newPassword.length < MIN_PASSWORD_LENGTH) return `The new password must have at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (newPassword !== confirmation) return 'The two passwords do not match.';
    const rows: { password_hash: string | null }[] = await this.db.query('SELECT password_hash FROM users WHERE id = ?', [userId]);
    if (rows[0] === undefined || rows[0].password_hash === null) return 'User not found.';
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
