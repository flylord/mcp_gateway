import { createHash } from 'node:crypto';
import { InMemoryAuthCodeStore } from './auth-codes.js';
import { AuthorizationService, type UpstreamGrants } from './authorize.js';
import { ClientMetadataResolver } from './client-metadata.js';
import { PendingAuthorizations, PendingAuthorizationNotFound } from './pending-authorizations.js';

const issuer = 'https://gw.example.com';
const clientId = 'https://chatgpt.com/oauth/abc/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const challenge = createHash('sha256').update('verifier-verifier-verifier-verifier-verifier').digest('base64url');
const user = { id: 7, username: 'alice' };

function params(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state: 'st-1',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: `${issuer}/mcp/b2b`,
    scope: 'mcp',
    ...overrides,
  };
}

function setup(granted: string[] = ['b2b'], now = { t: 1_000_000 }): { service: AuthorizationService; codes: InMemoryAuthCodeStore; now: { t: number } } {
  const resolver = new ClientMetadataResolver(
    async () =>
      new Response(JSON.stringify({ client_id: clientId, redirect_uris: [redirectUri] }), {
        headers: { 'content-type': 'application/json' },
      }),
  );
  const grants: UpstreamGrants = { isAllowed: async (_userId, upstream) => granted.includes(upstream) };
  const pending = new PendingAuthorizations({ now: () => now.t });
  const codes = new InMemoryAuthCodeStore({ now: () => now.t });
  const service = new AuthorizationService({ issuer, upstreams: { list: async () => [{ name: 'b2b' }, { name: 'pm' }] } }, resolver, pending, grants, codes);
  return { service, codes, now };
}

function redirectParams(location: string): URLSearchParams {
  const url = new URL(location);
  expect(`${url.origin}${url.pathname}`).toBe(redirectUri);
  return url.searchParams;
}

describe('AuthorizationService.start', () => {
  it('stores a valid request and sends the browser to login', async () => {
    const { service } = setup();
    const result = await service.start(params());
    expect(result.kind).toBe('login');
    if (result.kind !== 'login') {
      return;
    }
    expect(result.location).toBe(`${issuer}/login?request=${result.requestId}`);
    expect(result.requestId).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it.each([
    ['missing client_id', { client_id: undefined }],
    ['foreign client_id', { client_id: 'https://evil.example/oauth/x' }],
    ['missing redirect_uri', { redirect_uri: undefined }],
    ['unregistered redirect_uri', { redirect_uri: 'https://evil.example/cb' }],
    ['repeated client_id', { client_id: [clientId, clientId] }],
  ])('shows an error page and never redirects for %s', async (_name, override) => {
    const { service } = setup();
    const result = await service.start(params(override));
    expect(result.kind).toBe('error');
    if (result.kind !== 'error') {
      return;
    }
    expect(result.status).toBe(400);
    expect(result.body.iss).toBe(issuer);
    expect(['invalid_client', 'invalid_request']).toContain(result.body.error);
  });

  it.each([
    ['unsupported_response_type', { response_type: 'token' }],
    ['invalid_request', { state: undefined }],
    ['invalid_request', { state: '' }],
    ['invalid_request', { code_challenge: undefined }],
    ['invalid_request', { code_challenge: 'short' }],
    ['invalid_request', { code_challenge_method: undefined }],
    ['invalid_request', { code_challenge_method: 'plain' }],
    ['invalid_target', { resource: undefined }],
    ['invalid_target', { resource: `${issuer}/mcp/unknown` }],
    ['invalid_target', { resource: `https://other.example.com/mcp/b2b` }],
    ['invalid_target', { resource: `${issuer}/mcp/b2b/` }],
    ['invalid_request', { scope: ['a', 'b'] }],
  ])('redirects with %s and iss', async (error, override) => {
    const { service } = setup();
    const result = await service.start(params(override));
    expect(result.kind).toBe('redirect');
    if (result.kind !== 'redirect') {
      return;
    }
    const query = redirectParams(result.location);
    expect(query.get('error')).toBe(error);
    expect(query.get('iss')).toBe(issuer);
    expect(query.get('code')).toBeNull();
  });

  it('echoes state on error redirects when present', async () => {
    const { service } = setup();
    const result = await service.start(params({ response_type: 'token' }));
    if (result.kind !== 'redirect') {
      throw new Error('expected redirect');
    }
    expect(redirectParams(result.location).get('state')).toBe('st-1');
  });
});

describe('AuthorizationService.complete', () => {
  async function started(granted?: string[]): Promise<ReturnType<typeof setup> & { requestId: string }> {
    const ctx = setup(granted);
    const result = await ctx.service.start(params());
    if (result.kind !== 'login') {
      throw new Error('expected login');
    }
    return { ...ctx, requestId: result.requestId };
  }

  it('issues a code bound to the request for an allowed user', async () => {
    const { service, codes, requestId } = await started();
    const query = redirectParams(await service.complete(requestId, user));
    expect(query.get('state')).toBe('st-1');
    expect(query.get('iss')).toBe(issuer);
    const code = query.get('code')!;
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await codes.consume(code)).toEqual({
      userId: 7,
      clientId,
      redirectUri,
      codeChallenge: challenge,
      resource: `${issuer}/mcp/b2b`,
      scope: 'mcp',
    });
  });

  it('denies a user without a grant for the upstream', async () => {
    const { service, requestId } = await started(['pm']);
    const query = redirectParams(await service.complete(requestId, user));
    expect(query.get('error')).toBe('access_denied');
    expect(query.get('state')).toBe('st-1');
    expect(query.get('iss')).toBe(issuer);
    expect(query.get('code')).toBeNull();
  });

  it('accepts a pending request only once', async () => {
    const { service, requestId } = await started();
    await service.complete(requestId, user);
    await expect(service.complete(requestId, user)).rejects.toBeInstanceOf(PendingAuthorizationNotFound);
  });

  it('rejects an expired pending request', async () => {
    const { service, requestId, now } = await started();
    now.t += 10 * 60 * 1000 + 1;
    await expect(service.complete(requestId, user)).rejects.toBeInstanceOf(PendingAuthorizationNotFound);
  });

  it('exposes the pending request for the login page without consuming it', async () => {
    const { service, requestId } = await started();
    expect(service.pending(requestId)).toMatchObject({ clientId, upstream: 'b2b' });
    expect(service.pending('nope')).toBeUndefined();
    await expect(service.complete(requestId, user)).resolves.toContain('code=');
  });
});

describe('InMemoryAuthCodeStore', () => {
  const grant = { userId: 1, clientId, redirectUri, codeChallenge: challenge, resource: `${issuer}/mcp/b2b`, scope: undefined };

  it('consumes a code once', async () => {
    const codes = new InMemoryAuthCodeStore();
    const code = await codes.issue(grant);
    expect(await codes.consume(code)).toEqual(grant);
    expect(await codes.consume(code)).toBeUndefined();
  });

  it('expires codes after 60 seconds', async () => {
    const now = { t: 0 };
    const codes = new InMemoryAuthCodeStore({ now: () => now.t });
    const code = await codes.issue(grant);
    now.t = 60_001;
    expect(await codes.consume(code)).toBeUndefined();
  });
});
