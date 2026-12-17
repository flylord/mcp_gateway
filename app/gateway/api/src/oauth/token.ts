import { createHash, timingSafeEqual } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ACCESS_TOKEN_TTL_SECONDS, type AccessTokenIssuer } from './access-tokens.js';
import type { AuthCodeStore } from './auth-codes.js';
import type { UpstreamGrants } from './authorize.js';
import type { DbRefreshTokenStore, RefreshGrant } from './refresh-tokens.js';

export interface TokenSuccess {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope?: string;
}

export interface TokenErrorBody {
  error: 'invalid_request' | 'invalid_client' | 'invalid_grant' | 'unsupported_grant_type';
  error_description: string;
}

export type TokenResult = { kind: 'ok'; body: TokenSuccess } | { kind: 'error'; status: 400 | 401; body: TokenErrorBody };

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

function fail(error: TokenErrorBody['error'], description: string): TokenResult {
  return { kind: 'error', status: 400, body: { error, error_description: description } };
}

function param(form: Record<string, unknown>, name: string): string | undefined {
  const value = form[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Token endpoint logic for the authorization_code and refresh_token grants. */
export class TokenService {
  constructor(
    private readonly options: { issuer: string },
    private readonly db: DataSource,
    private readonly codes: AuthCodeStore,
    private readonly refreshTokens: DbRefreshTokenStore,
    private readonly accessTokens: AccessTokenIssuer,
    private readonly grants: UpstreamGrants,
  ) {}

  async exchange(form: Record<string, unknown>): Promise<TokenResult> {
    for (const [name, value] of Object.entries(form)) {
      if (Array.isArray(value)) return fail('invalid_request', `Repeated parameter: ${name}`);
    }
    if (form.client_assertion !== undefined || form.client_assertion_type !== undefined || form.client_secret !== undefined) {
      return { kind: 'error', status: 401, body: { error: 'invalid_client', error_description: 'Only public clients are supported; send no client authentication' } };
    }
    switch (param(form, 'grant_type')) {
      case 'authorization_code':
        return this.authorizationCode(form);
      case 'refresh_token':
        return this.refresh(form);
      default:
        return fail('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token');
    }
  }

  private async authorizationCode(form: Record<string, unknown>): Promise<TokenResult> {
    const code = param(form, 'code');
    const verifier = param(form, 'code_verifier');
    const clientId = param(form, 'client_id');
    const redirectUri = param(form, 'redirect_uri');
    if (!code || !verifier || !clientId || !redirectUri) {
      return fail('invalid_request', 'code, code_verifier, client_id and redirect_uri are required');
    }
    if (!VERIFIER.test(verifier)) return fail('invalid_grant', 'Invalid code_verifier');
    const grant = await this.codes.consume(code);
    if (grant === undefined) return fail('invalid_grant', 'Invalid or expired code');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (!sameString(challenge, grant.codeChallenge)) return fail('invalid_grant', 'PKCE verification failed');
    if (grant.clientId !== clientId || grant.redirectUri !== redirectUri) return fail('invalid_grant', 'Code was issued to another client or redirect_uri');
    const resource = param(form, 'resource');
    if (resource !== undefined && resource !== grant.resource) return fail('invalid_grant', 'resource does not match the authorization');
    if (!(await this.isActive(grant.userId, grant.resource))) return fail('invalid_grant', 'Access no longer granted');
    const refreshGrant: RefreshGrant = { userId: grant.userId, clientId, resource: grant.resource, scope: grant.scope };
    return this.respond(refreshGrant, await this.refreshTokens.issue(refreshGrant));
  }

  private async refresh(form: Record<string, unknown>): Promise<TokenResult> {
    const token = param(form, 'refresh_token');
    const clientId = param(form, 'client_id');
    if (!token || !clientId) return fail('invalid_request', 'refresh_token and client_id are required');
    const rotated = await this.refreshTokens.rotate(token);
    if (rotated.kind === 'reused') return fail('invalid_grant', 'Refresh token reused; all related tokens are revoked');
    if (rotated.kind === 'invalid') return fail('invalid_grant', 'Invalid, expired or revoked refresh token');
    const { grant, familyId } = rotated;
    const resource = param(form, 'resource');
    if (grant.clientId !== clientId || (resource !== undefined && resource !== grant.resource)) {
      await this.refreshTokens.revokeFamily(familyId);
      return fail('invalid_grant', 'Refresh token was issued to another client or resource');
    }
    if (!(await this.isActive(grant.userId, grant.resource))) {
      await this.refreshTokens.revokeFamily(familyId);
      return fail('invalid_grant', 'Access no longer granted');
    }
    return this.respond(grant, await this.refreshTokens.issue(grant, familyId));
  }

  private async respond(grant: RefreshGrant, refreshToken: string): Promise<TokenResult> {
    const accessToken = await this.accessTokens.issue(grant);
    return {
      kind: 'ok',
      body: {
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshToken,
        ...(grant.scope === undefined ? {} : { scope: grant.scope }),
      },
    };
  }

  private async isActive(userId: number, resource: string): Promise<boolean> {
    const prefix = `${this.options.issuer}/mcp/`;
    if (!resource.startsWith(prefix)) return false;
    const rows: { disabled: number }[] = await this.db.query('SELECT disabled FROM users WHERE id = ?', [userId]);
    if (rows[0] === undefined || Number(rows[0].disabled) === 1) return false;
    return this.grants.isAllowed(userId, resource.slice(prefix.length));
  }
}
