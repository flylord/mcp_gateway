import type { DataSource } from 'typeorm';
import { generatePassword, hashPassword } from '../auth/password.js';
import { generateTotpSecret, totpUri } from '../auth/totp.js';
import { MIN_PASSWORD_LENGTH } from '../auth/login-service.js';
import { seal } from '../crypto/secret-box.js';

export interface UserAdminOptions {
  encryptionKey: Buffer;
  issuer: string;
}

export interface UserSummary {
  username: string;
  admin: boolean;
  disabled: boolean;
  locked: boolean;
  failedLogins: number;
  upstreams: string[];
  createdAt: Date;
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MAX_USERNAME = 64;

/** Admin operations on users, upstream grants and tokens; used by the CLI. */
export class UserAdmin {
  constructor(
    private readonly db: DataSource,
    private readonly options: UserAdminOptions,
  ) {}

  /** Without a chosen password a temporary one is generated; a chosen password is permanent. */
  async createUser(email: string, chosenPassword?: string): Promise<{ username: string; password: string; totpUri: string }> {
    const username = email.trim().toLowerCase();
    if (!EMAIL.test(username) || username.length > MAX_USERNAME) {
      throw new Error(`Invalid username: ${email} (an email address, at most ${MAX_USERNAME} characters)`);
    }
    if (chosenPassword !== undefined && chosenPassword.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`The password must have at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    const existing = await this.db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (existing.length > 0) {
      throw new Error(`User already exists: ${username}`);
    }
    const password = chosenPassword ?? generatePassword();
    const secret = generateTotpSecret();
    await this.db.query('INSERT INTO users (username, password_hash, must_change_password, totp_secret) VALUES (?, ?, ?, ?)', [
      username,
      await hashPassword(password),
      chosenPassword === undefined ? 1 : 0,
      seal(this.options.encryptionKey, secret),
    ]);
    return { username, password, totpUri: totpUri(secret, username, this.options.issuer) };
  }

  async resetPassword(username: string): Promise<string> {
    const id = await this.userId(username);
    const password = generatePassword();
    await this.db.query('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL WHERE id = ?', [
      await hashPassword(password),
      id,
    ]);
    return password;
  }

  async resetTotp(username: string): Promise<string> {
    const id = await this.userId(username);
    const secret = generateTotpSecret();
    await this.db.query('UPDATE users SET totp_secret = ? WHERE id = ?', [seal(this.options.encryptionKey, secret), id]);
    return totpUri(secret, username, this.options.issuer);
  }

  async disable(username: string): Promise<void> {
    const id = await this.userId(username);
    await this.db.query('UPDATE users SET disabled = 1 WHERE id = ?', [id]);
    await this.revokeTokensWhere('user_id = ?', [id]);
  }

  async enable(username: string): Promise<void> {
    await this.db.query('UPDATE users SET disabled = 0 WHERE id = ?', [await this.userId(username)]);
  }

  async unlock(username: string): Promise<void> {
    await this.db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [await this.userId(username)]);
  }

  async grant(username: string, upstream: string): Promise<void> {
    if ((await this.db.query('SELECT 1 FROM upstreams WHERE name = ?', [upstream])).length === 0) throw new Error(`Unknown upstream: ${upstream}`);
    await this.db.query('INSERT IGNORE INTO user_upstreams (user_id, upstream_name) VALUES (?, ?)', [await this.userId(username), upstream]);
  }

  /** Returns false when the grant did not exist. */
  async revoke(username: string, upstream: string): Promise<boolean> {
    const result = await this.db.query('DELETE FROM user_upstreams WHERE user_id = ? AND upstream_name = ?', [
      await this.userId(username),
      upstream,
    ]);
    return result.affectedRows > 0;
  }

  async list(): Promise<UserSummary[]> {
    const rows: { id: number; username: string; is_admin: number; disabled: number; locked: number; failed_logins: number; created_at: Date; upstreams: string | null }[] =
      await this.db.query(`
        SELECT u.id, u.username, u.is_admin, u.disabled, u.failed_logins, u.created_at,
               (u.locked_until IS NOT NULL AND u.locked_until > NOW(3)) AS locked,
               GROUP_CONCAT(g.upstream_name ORDER BY g.upstream_name SEPARATOR ',') AS upstreams
        FROM users u LEFT JOIN user_upstreams g ON g.user_id = u.id
        GROUP BY u.id ORDER BY u.username`);
    return rows.map((row) => ({
      username: row.username,
      admin: Number(row.is_admin) === 1,
      disabled: Number(row.disabled) === 1,
      locked: Number(row.locked) === 1,
      failedLogins: row.failed_logins,
      upstreams: row.upstreams ? row.upstreams.split(',') : [],
      createdAt: row.created_at,
    }));
  }

  /** Revokes access tokens (generation bump), refresh tokens and unused auth codes; returns the number of refresh tokens revoked. */
  async revokeAllTokens(username?: string): Promise<number> {
    if (username === undefined) return this.revokeTokensWhere('1 = 1', []);
    return this.revokeTokensWhere('user_id = ?', [await this.userId(username)]);
  }

  private async revokeTokensWhere(condition: string, params: unknown[]): Promise<number> {
    return this.db.transaction(async (manager) => {
      const result = await manager.query(`UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE revoked_at IS NULL AND ${condition}`, params);
      await manager.query(`DELETE FROM auth_codes WHERE used_at IS NULL AND ${condition}`, params);
      await manager.query(`UPDATE users SET token_generation = token_generation + 1 WHERE ${condition.replace('user_id', 'id')}`, params);
      return result.affectedRows as number;
    });
  }

  private async userId(username: string): Promise<number> {
    const rows: { id: number }[] = await this.db.query('SELECT id FROM users WHERE username = ?', [username]);
    if (rows.length === 0) throw new Error(`User not found: ${username}`);
    return rows[0]!.id;
  }
}
