import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import type { GatewayConfig } from '../src/config/load-config.js';

const issuer = 'https://gw.example.com';
const config = {
  env: { issuer },
  upstreams: [{ name: 'b2b', url: 'http://localhost:1/mcp', auth: { type: 'bearer', mode: 'per_user' } }],
} as unknown as GatewayConfig;
const metadataUrl = `${issuer}/.well-known/oauth-protected-resource/mcp/b2b`;

describe('OAuth discovery', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('serves authorization server metadata', async () => {
    const response = await request(app.getHttpServer()).get('/.well-known/oauth-authorization-server');
    expect(response.status).toBe(200);
    expect(response.body.issuer).toBe(issuer);
    expect(response.body.code_challenge_methods_supported).toEqual(['S256']);
  });

  it('serves root protected resource metadata', async () => {
    const response = await request(app.getHttpServer()).get('/.well-known/oauth-protected-resource');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ resource: issuer, authorization_servers: [issuer] });
  });

  it('serves per upstream protected resource metadata', async () => {
    const response = await request(app.getHttpServer()).get('/.well-known/oauth-protected-resource/mcp/b2b');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ resource: `${issuer}/mcp/b2b`, authorization_servers: [issuer] });
  });

  it('returns 404 for an unknown upstream', async () => {
    expect((await request(app.getHttpServer()).get('/.well-known/oauth-protected-resource/mcp/nope')).status).toBe(404);
    expect((await request(app.getHttpServer()).post('/mcp/nope')).status).toBe(404);
  });

  it.each(['get', 'post', 'delete'] as const)('challenges %s /mcp/<name> without a token', async (method) => {
    const response = await request(app.getHttpServer())[method]('/mcp/b2b');
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe(`Bearer resource_metadata="${metadataUrl}"`);
  });

  it('marks a presented token as invalid', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/b2b').set('Authorization', 'Bearer x');
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe(`Bearer error="invalid_token", resource_metadata="${metadataUrl}"`);
  });
});
