import { createHmac, timingSafeEqual } from 'node:crypto';

export interface JwtClaims {
  iss: string;
  aud: string;
  sub: string;
  iat: number;
  exp: number;
  [claim: string]: unknown;
}

export interface JwtExpectations {
  issuer: string;
  audience: string;
  /** Seconds since the epoch. */
  now: number;
}

export class JwtError extends Error {
  override name = 'JwtError';
}

const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'at+jwt' })).toString('base64url');

function mac(key: Buffer, input: string): Buffer {
  return createHmac('sha256', key).update(input).digest();
}

export function signJwt(key: Buffer, claims: JwtClaims): string {
  const input = `${HEADER}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  return `${input}.${mac(key, input).toString('base64url')}`;
}

function decode(part: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // falls through to the error below
  }
  throw new JwtError('malformed token');
}

/** Verifies an HS256 JWT: signature, exp, aud and iss. */
export function verifyJwt(token: string, key: Buffer, expected: JwtExpectations): JwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new JwtError('malformed token');
  const [header, payload, signature] = parts as [string, string, string];
  if (decode(header).alg !== 'HS256') throw new JwtError('unsupported algorithm');
  const actual = Buffer.from(signature, 'base64url');
  const wanted = mac(key, `${header}.${payload}`);
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) throw new JwtError('bad signature');
  const claims = decode(payload);
  if (typeof claims.exp !== 'number' || claims.exp <= expected.now) throw new JwtError('token expired');
  if (claims.aud !== expected.audience) throw new JwtError('wrong audience');
  if (claims.iss !== expected.issuer) throw new JwtError('wrong issuer');
  if (typeof claims.sub !== 'string' || typeof claims.iat !== 'number') throw new JwtError('malformed token');
  return claims as JwtClaims;
}
