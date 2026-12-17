import { InvalidAccessToken, type AccessTokenClaims } from '../oauth/access-tokens.js';
import type { Upstream } from '../config/upstreams.js';
import { McpAccess } from './mcp-access.js';

const issuer = 'https://gw.example.com';

function access(grants: Record<number, string[]> = { 1: ['b2b'] }) {
  const verifier = {
    async verify(token: string, resource: string): Promise<AccessTokenClaims> {
      if (token !== `good:${resource}`) throw new InvalidAccessToken('bad');
      return { userId: 1, clientId: 'c', resource, scope: undefined };
    },
  };
  const upstreamGrants = { isAllowed: async (userId: number, upstream: string) => (grants[userId] ?? []).includes(upstream) };
  const upstreams = { get: async (name: string) => (['b2b', 'ponude'].includes(name) ? ({ name } as Upstream) : undefined) };
  return new McpAccess(issuer, upstreams, verifier, upstreamGrants);
}

describe('McpAccess', () => {
  it('returns not_found for an unknown upstream', async () => {
    expect(await access().check('nope', 'Bearer x')).toEqual({ kind: 'not_found' });
  });

  it('challenges a missing or non bearer header without invalid_token', async () => {
    for (const header of [undefined, '', 'Basic abc']) {
      const result = await access().check('b2b', header);
      expect(result).toEqual({ kind: 'unauthorized', challenge: `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp/b2b"`, error: 'unauthorized' });
    }
  });

  it('rejects an invalid token with invalid_token', async () => {
    const result = await access().check('b2b', 'Bearer bad');
    expect(result).toMatchObject({ kind: 'unauthorized', error: 'invalid_token' });
    expect(result.kind === 'unauthorized' && result.challenge).toContain('error="invalid_token"');
  });

  it('rejects a token issued for another upstream route', async () => {
    const result = await access({ 1: ['b2b', 'ponude'] }).check('ponude', `Bearer good:${issuer}/mcp/b2b`);
    expect(result).toMatchObject({ kind: 'unauthorized', error: 'invalid_token' });
  });

  it('forbids a valid token when the grant is missing', async () => {
    expect(await access({ 1: [] }).check('b2b', `Bearer good:${issuer}/mcp/b2b`)).toEqual({ kind: 'forbidden' });
  });

  it('allows a valid token with a grant', async () => {
    const result = await access().check('b2b', `bearer good:${issuer}/mcp/b2b`);
    expect(result).toEqual({ kind: 'allowed', claims: { userId: 1, clientId: 'c', resource: `${issuer}/mcp/b2b`, scope: undefined } });
  });
});
