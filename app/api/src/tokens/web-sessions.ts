import { randomBytes } from 'node:crypto';
import type { AuthenticatedUser } from '../oauth/authorize.js';

export const SESSION_COOKIE = 'gw_session';
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export interface WebSession {
  id: string;
  user: AuthenticatedUser;
}

/** In memory web sessions for the gateway pages, absolute TTL. */
export class WebSessions {
  private readonly entries = new Map<string, { user: AuthenticatedUser; expiresAt: number }>();

  constructor(
    private readonly ttlMs = SESSION_TTL_SECONDS * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  create(user: AuthenticatedUser): string {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(id);
      }
    }
    const id = randomBytes(32).toString('base64url');
    this.entries.set(id, { user, expiresAt: now + this.ttlMs });
    return id;
  }

  get(id: string | undefined): WebSession | undefined {
    if (id === undefined) {
      return undefined;
    }
    const entry = this.entries.get(id);
    if (entry === undefined || entry.expiresAt <= this.now()) {
      return undefined;
    }
    return { id, user: entry.user };
  }

  delete(id: string): void {
    this.entries.delete(id);
  }
}

export function sessionCookie(value: string, secure: boolean, maxAge = SESSION_TTL_SECONDS): string {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
