import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { JwtError, signJwt, verifyJwt } from './jwt.js';

export const ACCESS_TOKEN_TTL_SECONDS = 3600;

export interface AccessTokenClaims {
  userId: number;
  clientId: string;
  resource: string;
  scope: string | undefined;
}

export class InvalidAccessToken extends Error {
  override name = 'InvalidAccessToken';
}

interface UserTokenState {
  disabled: number;
  token_generation: number;
}

async function userState(db: DataSource, userId: number): Promise<UserTokenState | undefined> {
  const rows: UserTokenState[] = await db.query('SELECT disabled, token_generation FROM users WHERE id = ?', [userId]);
  return rows[0];
}

/** Issues 1 hour HS256 access JWTs carrying the user's token generation in `gen`. */
export class AccessTokenIssuer {
  constructor(
    private readonly db: DataSource,
    private readonly options: { issuer: string; key: Buffer; now?: () => number },
  ) {}

  async issue(claims: AccessTokenClaims): Promise<string> {
    const user = await userState(this.db, claims.userId);
    if (user === undefined) throw new Error(`User not found: ${claims.userId}`);
    const iat = Math.floor((this.options.now ?? Date.now)() / 1000);
    return signJwt(this.options.key, {
      iss: this.options.issuer,
      aud: claims.resource,
      sub: String(claims.userId),
      client_id: claims.clientId,
      ...(claims.scope === undefined ? {} : { scope: claims.scope }),
      iat,
      exp: iat + ACCESS_TOKEN_TTL_SECONDS,
      jti: randomUUID(),
      gen: user.token_generation,
    });
  }
}

/** Checks signature, exp, aud, iss, and that the user is active with an unchanged token generation. */
export class AccessTokenVerifier {
  constructor(
    private readonly db: DataSource,
    private readonly options: { issuer: string; key: Buffer; now?: () => number },
  ) {}

  async verify(token: string, resource: string): Promise<AccessTokenClaims> {
    let claims;
    try {
      claims = verifyJwt(token, this.options.key, {
        issuer: this.options.issuer,
        audience: resource,
        now: Math.floor((this.options.now ?? Date.now)() / 1000),
      });
    } catch (error) {
      if (error instanceof JwtError) throw new InvalidAccessToken(error.message);
      throw error;
    }
    const userId = Number(claims.sub);
    if (!Number.isInteger(userId) || typeof claims.client_id !== 'string' || typeof claims.gen !== 'number') {
      throw new InvalidAccessToken('malformed token');
    }
    const user = await userState(this.db, userId);
    if (user === undefined || Number(user.disabled) === 1) throw new InvalidAccessToken('user inactive');
    if (user.token_generation !== claims.gen) throw new InvalidAccessToken('token revoked');
    return { userId, clientId: claims.client_id, resource, scope: typeof claims.scope === 'string' ? claims.scope : undefined };
  }
}
