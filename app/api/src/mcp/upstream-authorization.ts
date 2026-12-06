import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { Upstream } from '../config/upstreams.js';
import { openCredential, type StoredCredential } from '../crypto/credential-box.js';

export const UPSTREAM_AUTHORIZATION = Symbol('UPSTREAM_AUTHORIZATION');

export type UpstreamCredential = { kind: 'ok'; authorization: string } | { kind: 'missing' };

/** Supplies the Authorization header value for a user's request to an upstream. */
export interface UpstreamAuthorization {
  authorization(upstream: Upstream, userId: number): Promise<UpstreamCredential>;
}

function header(type: Upstream['auth']['type'], secret: string): string {
  return type === 'bearer' ? `Bearer ${secret}` : `Basic ${Buffer.from(secret, 'utf8').toString('base64')}`;
}

/** Shared secrets from the environment, per user secrets decrypted from user_credentials. */
export class DbUpstreamAuthorization implements UpstreamAuthorization {
  constructor(
    private readonly db: DataSource,
    private readonly encryptionKey: Buffer,
    private readonly env: Record<string, string | undefined>,
    private readonly logger: Pick<Logger, 'warn'> = new Logger(DbUpstreamAuthorization.name),
  ) {}

  async authorization(upstream: Upstream, userId: number): Promise<UpstreamCredential> {
    const { auth } = upstream;
    let secret: string | undefined;
    if (auth.mode === 'shared') {
      secret = this.env[auth.secretEnv]?.trim();
    } else {
      const rows: StoredCredential[] = await this.db.query('SELECT credential, key_version FROM user_credentials WHERE user_id = ? AND upstream_name = ?', [userId, upstream.name]);
      if (rows[0]) {
        try {
          secret = openCredential(this.encryptionKey, userId, upstream.name, rows[0]);
        } catch (error) {
          this.logger.warn(`Unreadable credential for user ${userId} on ${upstream.name}: ${(error as Error).message}`);
        }
      }
    }
    return secret ? { kind: 'ok', authorization: header(auth.type, secret) } : { kind: 'missing' };
  }
}
