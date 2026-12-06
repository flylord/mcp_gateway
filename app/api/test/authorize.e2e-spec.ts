import { createHash } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import type { GatewayConfig } from '../src/config/load-config.js';
import { AuthorizationService, UPSTREAM_GRANTS, type UpstreamGrants } from '../src/oauth/authorize.js';
import { CLIENT_METADATA_FETCHER } from '../src/oauth/client-metadata.provider.js';

const issuer = 'https://gw.example.com';
const clientId = 'https://chatgpt.com/oauth/abc/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const config = {
  env: { issuer },
  upstreams: [{ name: 'b2b', url: 'http://localhost:1/mcp', auth: { type: 'bearer', mode: 'per_user' } }],
} as unknown as GatewayConfig;
const query = {
  response_type: 'code',
  client_id: clientId,
  redirect_uri: redirectUri,
  state: 'xyz',
  code_challenge: createHash('sha256').update('v'.repeat(43)).digest('base64url'),
  code_challenge_method: 'S256',
  resource: `${issuer}/mcp/b2b`,
};

describe('GET /authorize', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(CLIENT_METADATA_FETCHER)
      .useValue(
        async (): Promise<Response> =>
          new Response(JSON.stringify({ client_id: clientId, redirect_uris: [redirectUri] }), {
            headers: { 'content-type': 'application/json' },
          }),
      )
      .overrideProvider(UPSTREAM_GRANTS)
      .useValue({ isAllowed: async (userId: number) => userId === 1 } satisfies UpstreamGrants)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('redirects to login, then a fake authenticated user gets a code', async () => {
    const response = await request(app.getHttpServer()).get('/authorize').query(query);
    expect(response.status).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    const login = new URL(response.headers.location!);
    expect(`${login.origin}${login.pathname}`).toBe(`${issuer}/login`);
    const location = new URL(await app.get(AuthorizationService).complete(login.searchParams.get('request')!, { id: 1, username: 'alice' }));
    expect(location.searchParams.get('code')).toBeTruthy();
    expect(location.searchParams.get('state')).toBe('xyz');
    expect(location.searchParams.get('iss')).toBe(issuer);
  });

  it('redirects protocol errors to the client with iss', async () => {
    const response = await request(app.getHttpServer())
      .get('/authorize')
      .query({ ...query, code_challenge_method: 'plain' });
    expect(response.status).toBe(302);
    const location = new URL(response.headers.location!);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('iss')).toBe(issuer);
  });

  it('answers an unverified redirect_uri with 400 and iss', async () => {
    const response = await request(app.getHttpServer())
      .get('/authorize')
      .query({ ...query, redirect_uri: 'https://evil.example/cb' });
    expect(response.status).toBe(400);
    expect(response.headers.location).toBeUndefined();
    expect(response.body).toMatchObject({ error: 'invalid_request', iss: issuer });
  });
});
