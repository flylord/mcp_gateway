import { ClientMetadataResolver, ClientRegistrationError, isAllowedClientId, type Fetcher } from './client-metadata.js';

const clientId = 'https://chatgpt.com/oauth/abc123/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';

function doc(overrides: Record<string, unknown> = {}) {
  return { client_id: clientId, client_name: 'ChatGPT', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none', ...overrides };
}

type FakeFetcher = Fetcher & { calls: Array<{ url: string; init: RequestInit }> };

function fakeFetcher(...steps: Array<() => Promise<Response>>): FakeFetcher {
  const calls: FakeFetcher['calls'] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    const step = steps[Math.min(calls.length, steps.length) - 1]!;
    return step();
  };
  return Object.assign(fetcher, { calls });
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
}

function jsonFetcher(body: unknown, init: ResponseInit = {}): FakeFetcher {
  return fakeFetcher(async () => jsonResponse(body, init));
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(ClientRegistrationError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('isAllowedClientId', () => {
  it('accepts https chatgpt.com URLs under /oauth/', () => {
    expect(isAllowedClientId(clientId)).toBe(true);
  });

  it.each([
    'http://chatgpt.com/oauth/x',
    'https://evil.com/oauth/x',
    'https://chatgpt.com.evil.com/oauth/x',
    'https://sub.chatgpt.com/oauth/x',
    'https://chatgpt.com:8443/oauth/x',
    'https://user@chatgpt.com/oauth/x',
    'https://chatgpt.com/other/x',
    'https://chatgpt.com/oauth/',
    'https://chatgpt.com/oauth/../x',
    'https://chatgpt.com/oauth/x#frag',
    'not a url',
    '',
  ])('rejects %s', (id) => {
    expect(isAllowedClientId(id)).toBe(false);
  });
});

describe('ClientMetadataResolver', () => {
  it('fetches and returns the metadata document', async () => {
    const fetcher = jsonFetcher(doc());
    const resolver = new ClientMetadataResolver(fetcher);
    await expect(resolver.resolve(clientId)).resolves.toMatchObject({ clientId, redirectUris: [redirectUri], clientName: 'ChatGPT' });
    expect(fetcher.calls).toHaveLength(1);
    expect(fetcher.calls[0]).toMatchObject({ url: clientId, init: { redirect: 'error' } });
  });

  it('accepts a confidential default that also supports none', async () => {
    const fetcher = jsonFetcher(doc({ token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'] }));
    await expect(new ClientMetadataResolver(fetcher).resolve(clientId)).resolves.toMatchObject({ clientId });
  });

  it.each([undefined, ['private_key_jwt'], 'none'])('rejects private_key_jwt with supported methods %p', async (supported) => {
    const fetcher = jsonFetcher(doc({ token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: supported }));
    await expectCode(new ClientMetadataResolver(fetcher).resolve(clientId), 'invalid_client');
  });

  it('rejects a foreign client_id without fetching', async () => {
    const fetcher = jsonFetcher(doc());
    await expectCode(new ClientMetadataResolver(fetcher).resolve('https://evil.com/oauth/x'), 'invalid_client');
    expect(fetcher.calls).toHaveLength(0);
  });

  it('caches the document until the TTL expires', async () => {
    let now = 0;
    const fetcher = jsonFetcher(doc());
    const resolver = new ClientMetadataResolver(fetcher, { ttlMs: 1000, now: () => now });
    await resolver.resolve(clientId);
    now = 999;
    await resolver.resolve(clientId);
    expect(fetcher.calls).toHaveLength(1);
    now = 1000;
    await resolver.resolve(clientId);
    expect(fetcher.calls).toHaveLength(2);
  });

  it('shares one fetch between concurrent calls', async () => {
    const fetcher = jsonFetcher(doc());
    const resolver = new ClientMetadataResolver(fetcher);
    await Promise.all([resolver.resolve(clientId), resolver.resolve(clientId)]);
    expect(fetcher.calls).toHaveLength(1);
  });

  it('does not cache failures', async () => {
    const fetcher = fakeFetcher(
      async () => new Response('down', { status: 503 }),
      async () => jsonResponse(doc()),
    );
    const resolver = new ClientMetadataResolver(fetcher);
    await expectCode(resolver.resolve(clientId), 'invalid_client');
    await expect(resolver.resolve(clientId)).resolves.toBeDefined();
  });

  it('rejects a network error', async () => {
    const fetcher = fakeFetcher(async () => {
      throw new TypeError('fetch failed');
    });
    await expectCode(new ClientMetadataResolver(fetcher).resolve(clientId), 'invalid_client');
  });

  it.each([
    ['a non JSON content type', jsonFetcher(doc(), { headers: { 'content-type': 'text/html' } })],
    ['invalid JSON', fakeFetcher(async () => new Response('{', { headers: { 'content-type': 'application/json' } }))],
    ['a JSON array', jsonFetcher([doc()])],
    ['a mismatched client_id', jsonFetcher(doc({ client_id: 'https://chatgpt.com/oauth/other' }))],
    ['missing redirect_uris', jsonFetcher(doc({ redirect_uris: undefined }))],
    ['empty redirect_uris', jsonFetcher(doc({ redirect_uris: [] }))],
    ['a non string redirect_uri', jsonFetcher(doc({ redirect_uris: [1] }))],
    ['a non https redirect_uri', jsonFetcher(doc({ redirect_uris: ['http://chatgpt.com/cb'] }))],
    ['a confidential auth method', jsonFetcher(doc({ token_endpoint_auth_method: 'client_secret_basic' }))],
    ['an oversized body', jsonFetcher(doc({ client_name: 'x'.repeat(70_000) }))],
  ])('rejects a document with %s', async (_label, fetcher) => {
    await expectCode(new ClientMetadataResolver(fetcher).resolve(clientId), 'invalid_client');
  });

  it('accepts a listed redirect_uri by exact match', async () => {
    const resolver = new ClientMetadataResolver(jsonFetcher(doc()));
    await expect(resolver.assertRedirectUri(clientId, redirectUri)).resolves.toMatchObject({ clientId });
  });

  it.each([`${redirectUri}/`, `${redirectUri}?x=1`, 'https://evil.com/cb', ''])('rejects redirect_uri %s', async (uri) => {
    const resolver = new ClientMetadataResolver(jsonFetcher(doc()));
    await expectCode(resolver.assertRedirectUri(clientId, uri), 'invalid_request');
  });
});
