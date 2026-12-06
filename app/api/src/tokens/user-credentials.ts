import type { DataSource } from 'typeorm';
import { CREDENTIAL_KEY_VERSION, sealCredential } from '../crypto/credential-box.js';

export interface CredentialStatus {
  upstream: string;
  updatedAt: Date;
}

/** Writes and lists a user's encrypted upstream credentials; never returns a secret. */
export class UserCredentials {
  constructor(
    private readonly db: DataSource,
    private readonly encryptionKey: Buffer,
  ) {}

  async isActiveUser(userId: number): Promise<boolean> {
    const rows: unknown[] = await this.db.query('SELECT id FROM users WHERE id = ? AND disabled = 0', [userId]);
    return rows.length > 0;
  }

  async grantedUpstreams(userId: number): Promise<Set<string>> {
    const rows: { upstream_name: string }[] = await this.db.query('SELECT upstream_name FROM user_upstreams WHERE user_id = ?', [userId]);
    return new Set(rows.map((row) => row.upstream_name));
  }

  async statuses(userId: number): Promise<Map<string, Date>> {
    const rows: { upstream_name: string; updated_at: Date }[] = await this.db.query('SELECT upstream_name, updated_at FROM user_credentials WHERE user_id = ?', [userId]);
    return new Map(rows.map((row) => [row.upstream_name, row.updated_at]));
  }

  async save(userId: number, upstream: string, secret: string): Promise<void> {
    const box = sealCredential(this.encryptionKey, userId, upstream, secret);
    await this.db.query(
      'INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE credential = VALUES(credential), key_version = VALUES(key_version), updated_at = CURRENT_TIMESTAMP(3)',
      [userId, upstream, box, CREDENTIAL_KEY_VERSION],
    );
  }

  async delete(userId: number, upstream: string): Promise<void> {
    await this.db.query('DELETE FROM user_credentials WHERE user_id = ? AND upstream_name = ?', [userId, upstream]);
  }
}
