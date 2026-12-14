import { type AccessTokenClaims, InvalidAccessToken } from '../oauth/access-tokens.js';
import type { UpstreamGrants } from '../oauth/authorize.js';
import { bearerChallenge, resourceUrl } from '../oauth/discovery.js';
import type { UpstreamStore } from '../config/upstream-store.js';

export type McpAccessResult =
  | { kind: 'allowed'; claims: AccessTokenClaims }
  | { kind: 'not_found' }
  | { kind: 'unauthorized'; challenge: string; error: 'unauthorized' | 'invalid_token' }
  | { kind: 'forbidden' };

interface TokenVerifier {
  verify(token: string, resource: string): Promise<AccessTokenClaims>;
}

/** Decides whether a request to /mcp/<name> may reach the upstream. */
export class McpAccess {
  constructor(
    private readonly issuer: string,
    private readonly upstreams: Pick<UpstreamStore, 'get'>,
    private readonly verifier: TokenVerifier,
    private readonly grants: UpstreamGrants,
  ) {}

  async check(name: string, authorization: string | undefined): Promise<McpAccessResult> {
    if ((await this.upstreams.get(name)) === undefined) return { kind: 'not_found' };
    const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? '');
    if (match === null) return { kind: 'unauthorized', challenge: bearerChallenge(this.issuer, name, false), error: 'unauthorized' };
    let claims: AccessTokenClaims;
    try {
      claims = await this.verifier.verify(match[1]!, resourceUrl(this.issuer, name));
    } catch (error) {
      if (!(error instanceof InvalidAccessToken)) throw error;
      return { kind: 'unauthorized', challenge: bearerChallenge(this.issuer, name, true), error: 'invalid_token' };
    }
    if (!(await this.grants.isAllowed(claims.userId, name))) return { kind: 'forbidden' };
    return { kind: 'allowed', claims };
  }
}
