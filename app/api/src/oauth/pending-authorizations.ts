import { randomBytes } from 'node:crypto';

export interface AuthorizationRequest {
  clientId: string;
  clientName: string | undefined;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  resource: string;
  upstream: string;
  scope: string | undefined;
}

export class PendingAuthorizationNotFound extends Error {
  constructor() {
    super('authorization request not found or expired');
    this.name = 'PendingAuthorizationNotFound';
  }
}

/** Validated authorize requests waiting for login, kept server side by opaque id. */
export class PendingAuthorizations {
  private readonly entries = new Map<string, { request: AuthorizationRequest; expiresAt: number }>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: { ttlMs?: number; now?: () => number } = {}) {
    this.ttlMs = options.ttlMs ?? 10 * 60 * 1000;
    this.now = options.now ?? Date.now;
  }

  create(request: AuthorizationRequest): string {
    this.sweep();
    const id = randomBytes(32).toString('base64url');
    this.entries.set(id, { request, expiresAt: this.now() + this.ttlMs });
    return id;
  }

  get(id: string): AuthorizationRequest | undefined {
    const entry = this.entries.get(id);
    if (entry === undefined || entry.expiresAt <= this.now()) {
      return undefined;
    }
    return entry.request;
  }

  take(id: string): AuthorizationRequest {
    const request = this.get(id);
    this.entries.delete(id);
    if (request === undefined) {
      throw new PendingAuthorizationNotFound();
    }
    return request;
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(id);
      }
    }
  }
}
