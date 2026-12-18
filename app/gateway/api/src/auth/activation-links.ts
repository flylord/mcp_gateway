import { createHash, randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { open, seal } from '../crypto/secret-box.js';
import { MIN_PASSWORD_LENGTH } from './login-service.js';
import { hashPassword } from './password.js';
import { generateTotpSecret, verifyTotp } from './totp.js';

export const ACTIVATION_TTL_MS = 72 * 3600 * 1000;

export const LINK_INVALID = 'This link is no longer valid. Ask your administrator for a new one.';

export interface Activation {
  userId: number;
  username: string;
  needsPassword: boolean;
  needsTotp: boolean;
  totpSecret: Buffer | undefined;
}

export type ActivationResult = { ok: true; username: string } | { ok: false; error: string };

interface ActivationRow {
  user_id: number;
  username: string;
  has_password: number;
  has_totp: number;
  pending_totp: Buffer | null;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** One time links that let a user set the password and TOTP the admin cleared. */
export class ActivationLinks {
  constructor(
    private readonly db: DataSource,
    private readonly options: { encryptionKey: Buffer; issuer: string; now?: () => number },
  ) {}

  async issue(userId: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query('REPLACE INTO user_activations (user_id, token_hash, pending_totp, expires_at) VALUES (?, ?, NULL, ?)', [
      userId,
      hashToken(token),
      new Date(this.now() + ACTIVATION_TTL_MS),
    ]);
    return `${this.options.issuer.replace(/\/$/, '')}/activate/${token}`;
  }

  async open(token: string): Promise<Activation | undefined> {
    const row = await this.find(token);
    if (row === undefined) {
      return undefined;
    }
    const needsPassword = Number(row.has_password) === 0;
    const needsTotp = Number(row.has_totp) === 0;
    if (!needsPassword && !needsTotp) {
      return undefined;
    }
    let totpSecret: Buffer | undefined;
    if (needsTotp) {
      totpSecret = await this.pendingTotp(row);
    }
    return { userId: row.user_id, username: row.username, needsPassword, needsTotp, totpSecret };
  }

  async complete(token: string, input: { password: string; confirm: string; code: string }): Promise<ActivationResult> {
    const activation = await this.open(token);
    if (activation === undefined) {
      return { ok: false, error: LINK_INVALID };
    }
    if (activation.needsPassword && input.password.length < MIN_PASSWORD_LENGTH) {
      return { ok: false, error: `The password must have at least ${MIN_PASSWORD_LENGTH} characters.` };
    }
    if (activation.needsPassword && input.password !== input.confirm) {
      return { ok: false, error: 'The two passwords do not match.' };
    }
    if (activation.totpSecret !== undefined && !verifyTotp(activation.totpSecret, input.code, this.now())) {
      return { ok: false, error: 'The authenticator code is not correct. Check the time on your phone and try again.' };
    }
    const passwordHash = activation.needsPassword ? await hashPassword(input.password) : null;
    const sealedTotp = activation.totpSecret === undefined ? null : seal(this.options.encryptionKey, activation.totpSecret);
    const done = await this.db.transaction(async (manager) => {
      const deleted = await manager.query('DELETE FROM user_activations WHERE token_hash = ?', [hashToken(token)]);
      if (Number(deleted.affectedRows) !== 1) {
        return false;
      }
      await manager.query(
        `UPDATE users SET password_hash = COALESCE(?, password_hash), totp_secret = COALESCE(?, totp_secret),
           must_change_password = 0, failed_logins = 0, locked_until = NULL WHERE id = ?`,
        [passwordHash, sealedTotp, activation.userId],
      );
      return true;
    });
    if (!done) {
      return { ok: false, error: LINK_INVALID };
    }
    return { ok: true, username: activation.username };
  }

  private async pendingTotp(row: ActivationRow): Promise<Buffer> {
    if (row.pending_totp !== null) {
      return open(this.options.encryptionKey, row.pending_totp);
    }
    await this.db.query('UPDATE user_activations SET pending_totp = ? WHERE user_id = ? AND pending_totp IS NULL', [
      seal(this.options.encryptionKey, generateTotpSecret()),
      row.user_id,
    ]);
    const rows: { pending_totp: Buffer }[] = await this.db.query('SELECT pending_totp FROM user_activations WHERE user_id = ?', [row.user_id]);
    return open(this.options.encryptionKey, rows[0]!.pending_totp);
  }

  private async find(token: string): Promise<ActivationRow | undefined> {
    const rows: ActivationRow[] = await this.db.query(
      `SELECT a.user_id, u.username, a.pending_totp,
              (u.password_hash IS NOT NULL) AS has_password, (u.totp_secret IS NOT NULL) AS has_totp
       FROM user_activations a JOIN users u ON u.id = a.user_id
       WHERE a.token_hash = ? AND a.expires_at > ? AND u.disabled = 0`,
      [hashToken(token), new Date(this.now())],
    );
    return rows[0];
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}
