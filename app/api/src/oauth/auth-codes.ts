import { createHash, randomBytes } from 'node:crypto';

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
