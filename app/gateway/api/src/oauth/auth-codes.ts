import { createHash, randomBytes } from 'node:crypto';
import type { DataSource } from 'typeorm';

export interface AuthCodeGrant {
  userId: number;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  scope: string | undefined;
}

export interface AuthCodeStore {
  issue(grant: AuthCodeGrant): Promise<string>;
  /** Returns the grant once; later calls and expired codes return undefined. */
  consume(code: string): Promise<AuthCodeGrant | undefined>;
}

export const AUTH_CODE_STORE = Symbol('AUTH_CODE_STORE');

function hash(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** Single use authorization codes, stored by hash, 60 second lifetime. */
export class InMemoryAuthCodeStore implements AuthCodeStore {
  private readonly entries = new Map<string, { grant: AuthCodeGrant; expiresAt: number }>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: { ttlMs?: number; now?: () => number } = {}) {
    this.ttlMs = options.ttlMs ?? 60 * 1000;
    this.now = options.now ?? Date.now;
  }

  async issue(grant: AuthCodeGrant): Promise<string> {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
    const code = randomBytes(32).toString('base64url');
    this.entries.set(hash(code), { grant, expiresAt: now + this.ttlMs });
    return code;
  }

  async consume(code: string): Promise<AuthCodeGrant | undefined> {
    const key = hash(code);
    const entry = this.entries.get(key);
    this.entries.delete(key);
    if (entry === undefined || entry.expiresAt <= this.now()) {
      return undefined;
    }
    return entry.grant;
  }
}

interface AuthCodeRow {
  user_id: number;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  resource: string;
  scope: string | null;
}

/** Single use authorization codes in the auth_codes table, stored by hash, 60 second lifetime. */
export class DbAuthCodeStore implements AuthCodeStore {
  constructor(private readonly db: DataSource) {}

  async issue(grant: AuthCodeGrant): Promise<string> {
    const code = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM auth_codes WHERE expires_at < NOW(3) - INTERVAL 1 DAY');
    await this.db.query(
      `INSERT INTO auth_codes (code_hash, user_id, client_id, redirect_uri, code_challenge, resource, scope, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3), NOW(3) + INTERVAL 60 SECOND)`,
      [hash(code), grant.userId, grant.clientId, grant.redirectUri, grant.codeChallenge, grant.resource, grant.scope ?? null],
    );
    return code;
  }

  async consume(code: string): Promise<AuthCodeGrant | undefined> {
    const key = hash(code);
    const result = await this.db.query('UPDATE auth_codes SET used_at = NOW(3) WHERE code_hash = ? AND used_at IS NULL AND expires_at > NOW(3)', [key]);
    if (result.affectedRows !== 1) return undefined;
    const rows: AuthCodeRow[] = await this.db.query(
      'SELECT user_id, client_id, redirect_uri, code_challenge, resource, scope FROM auth_codes WHERE code_hash = ?',
      [key],
    );
    const row = rows[0];
    if (row === undefined) return undefined;
    return {
      userId: row.user_id,
      clientId: row.client_id,
      redirectUri: row.redirect_uri,
      codeChallenge: row.code_challenge,
      resource: row.resource,
      scope: row.scope ?? undefined,
    };
  }
}
