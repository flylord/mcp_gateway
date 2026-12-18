import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { Upstream } from '../config/upstreams.js';
import { open } from '../crypto/secret-box.js';

export const UPSTREAM_AUTHORIZATION = Symbol('UPSTREAM_AUTHORIZATION');

/** Header that carries the upstream credential, Authorization or an API key header. */
export interface CredentialHeader {
  name: string;
  value: string;
}

export type UpstreamCredential = { kind: 'ok'; header: CredentialHeader } | { kind: 'missing' };

/** Supplies the credential header for a request to an upstream. */
export interface UpstreamAuthorization {
  authorization(upstream: Upstream): Promise<UpstreamCredential>;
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

/** Secret decrypted from upstreams.secret, entered by the upstream's owner. */
export class DbUpstreamAuthorization implements UpstreamAuthorization {
  constructor(
    private readonly db: DataSource,
    private readonly encryptionKey: Buffer,
    private readonly logger: Pick<Logger, 'warn'> = new Logger(DbUpstreamAuthorization.name),
  ) {}

  async authorization(upstream: Upstream): Promise<UpstreamCredential> {
    let secret: string | undefined;
    const rows: { secret: Buffer | null }[] = await this.db.query('SELECT secret FROM upstreams WHERE name = ?', [upstream.name]);
    if (rows[0]?.secret) {
      try {
        secret = open(this.encryptionKey, rows[0].secret).toString('utf8');
      } catch (error) {
        this.logger.warn(`Unreadable secret for ${upstream.name}: ${(error as Error).message}`);
      }
    }
    return secret ? { kind: 'ok', header: credentialHeader(upstream.auth, secret) } : { kind: 'missing' };
  }
}
