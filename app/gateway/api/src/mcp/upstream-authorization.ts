import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { Upstream } from '../config/upstreams.js';
import { openCredential, type StoredCredential } from '../crypto/credential-box.js';
import { open } from '../crypto/secret-box.js';

export const UPSTREAM_AUTHORIZATION = Symbol('UPSTREAM_AUTHORIZATION');

/** Header that carries the upstream credential, Authorization or an API key header. */
export interface CredentialHeader {
  name: string;
  value: string;
}

export type UpstreamCredential = { kind: 'ok'; header: CredentialHeader } | { kind: 'missing' };

/** Supplies the credential header for a user's request to an upstream. */
export interface UpstreamAuthorization {
  authorization(upstream: Upstream, userId: number): Promise<UpstreamCredential>;
}

/** Builds the header sent upstream for a secret under the upstream's auth type. */
export function credentialHeader(auth: Upstream['auth'], secret: string): CredentialHeader {
  if (auth.type === 'api_key') {
    return { name: auth.header!, value: secret };
  }
  if (auth.type === 'basic') {
    return { name: 'Authorization', value: `Basic ${Buffer.from(secret, 'utf8').toString('base64')}` };
  }
  return { name: 'Authorization', value: `Bearer ${secret}` };
}

/** Shared secrets decrypted from upstreams.secret, per user secrets from user_credentials. */
export class DbUpstreamAuthorization implements UpstreamAuthorization {
  constructor(
    private readonly db: DataSource,
    private readonly encryptionKey: Buffer,
    private readonly logger: Pick<Logger, 'warn'> = new Logger(DbUpstreamAuthorization.name),
  ) {}

  async authorization(upstream: Upstream, userId: number): Promise<UpstreamCredential> {
    const { auth } = upstream;
    let secret: string | undefined;
    if (auth.mode === 'shared') {
      const rows: { secret: Buffer | null }[] = await this.db.query('SELECT secret FROM upstreams WHERE name = ?', [upstream.name]);
      if (rows[0]?.secret) {
        try {
          secret = open(this.encryptionKey, rows[0].secret).toString('utf8');
        } catch (error) {
          this.logger.warn(`Unreadable shared secret for ${upstream.name}: ${(error as Error).message}`);
        }
      }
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
    return secret ? { kind: 'ok', header: credentialHeader(auth, secret) } : { kind: 'missing' };
  }
}
