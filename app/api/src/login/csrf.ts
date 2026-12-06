import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const CSRF_COOKIE = 'gw_login';

/** Double submit CSRF: the form token is an HMAC of a random HttpOnly cookie value. */
export class LoginCsrf {
  private readonly key: Buffer;

  constructor(secret: Buffer) {
    this.key = createHmac('sha256', secret).update('login-csrf').digest();
  }

  newCookieValue(): string {
    return randomBytes(32).toString('base64url');
  }

  token(cookieValue: string): string {
    return createHmac('sha256', this.key).update(cookieValue).digest('base64url');
  }

  verify(cookieValue: string | undefined, token: string): boolean {
    if (!cookieValue) return false;
    const expected = Buffer.from(this.token(cookieValue));
    const given = Buffer.from(token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}
