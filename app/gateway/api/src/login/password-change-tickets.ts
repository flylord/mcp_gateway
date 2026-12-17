import { randomBytes } from 'node:crypto';
import type { AuthenticatedUser } from '../oauth/authorize.js';

export interface PasswordChangeTicket {
  user: AuthenticatedUser;
  requestId: string;
}

/** Short lived proof that a user passed password and TOTP and must now change the password. */
export class PasswordChangeTickets {
  private readonly entries = new Map<string, { ticket: PasswordChangeTicket; expiresAt: number }>();

  constructor(
    private readonly ttlMs = 5 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  create(ticket: PasswordChangeTicket): string {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(id);
    }
    const id = randomBytes(32).toString('base64url');
    this.entries.set(id, { ticket, expiresAt: now + this.ttlMs });
    return id;
  }

  get(id: string): PasswordChangeTicket | undefined {
    const entry = this.entries.get(id);
    return entry !== undefined && entry.expiresAt > this.now() ? entry.ticket : undefined;
  }

  delete(id: string): void {
    this.entries.delete(id);
  }
}
