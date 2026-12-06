import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import type { Upstream } from '../src/config/upstreams.js';
import { sealCredential } from '../src/crypto/credential-box.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig } from './support/test-config.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';
const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } };
const basic = (pair: string) => `Basic ${Buffer.from(pair).toString('base64')}`;

const auths: Record<string, Upstream['auth']> = {
  shared_bearer: { type: 'bearer', mode: 'shared', secretEnv: 'TEST_SHARED_BEARER' },
  shared_basic: { type: 'basic', mode: 'shared', secretEnv: 'TEST_SHARED_BASIC' },
  user_bearer: { type: 'bearer', mode: 'per_user' },
  user_basic: { type: 'basic', mode: 'per_user' },
  user_missing: { type: 'bearer', mode: 'per_user' },
  shared_key: { type: 'api_key', header: 'X-Api-Key', mode: 'shared', secretEnv: 'TEST_SHARED_KEY' },
  user_key: { type: 'api_key', header: 'X-Api-Key', mode: 'per_user' },
};
const names = Object.keys(auths);

describeDb('upstream credential injection', () => {
  let app: INestApplication;
  let db: DataSource;
  const servers: Record<string, FakeMcpServer> = {};
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    process.env.TEST_SHARED_BEARER = 'shared-token';
    process.env.TEST_SHARED_BASIC = 'wpadmin:abcd efgh ijkl';
    process.env.TEST_SHARED_KEY = 'shared-key';
    for (const name of names) servers[name] = await startFakeMcpServer({ sessions: false });
    const config = await testConfig(issuer, names, Object.fromEntries(names.map((n) => [n, servers[n]!.url])));
    config.upstreams = config.upstreams.map((u) => ({ ...u, auth: auths[u.name]! }));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await db.query('DELETE FROM users');
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer, upstreams: names });
    await admin.createUser('alice');
    for (const name of names) await admin.grant('alice', name);
    const userId = (await db.query("SELECT id FROM users WHERE username = 'alice'"))[0].id;
    const store = (upstream: string, secret: string) =>
      db.query('INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) VALUES (?, ?, ?, 1)', [userId, upstream, sealCredential(config.env.encryptionKey, userId, upstream, secret)]);
    await store('user_bearer', 'alice-token');
    await store('user_basic', 'alice:app pass word');
    await store('user_key', 'alice-key');
    for (const name of names) {
      tokens[name] = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
    }
  });

  beforeEach(() => Object.values(servers).forEach((s) => s.reset()));

  afterAll(async () => {
    await db?.query('DELETE FROM users');
    await app?.close();
    await Promise.all(Object.values(servers).map((s) => s.close()));
  });

  const post = (name: string, body: unknown = call) =>
    request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', `Bearer ${tokens[name]}`).set('Accept', accept).send(body as object);

  it.each([
    ['shared_bearer', 'Bearer shared-token'],
    ['shared_basic', basic('wpadmin:abcd efgh ijkl')],
    ['user_bearer', 'Bearer alice-token'],
    ['user_basic', basic('alice:app pass word')],
  ])('sends the %s credential to the upstream instead of the gateway token', async (name, expected) => {
    const response = await post(name);
    expect(response.status).toBe(200);
    expect(servers[name]!.requests[0]!.headers.authorization).toBe(expected);
  });

  it.each([
    ['shared_key', 'shared-key'],
    ['user_key', 'alice-key'],
  ])('sends the %s API key in its configured header and no Authorization', async (name, expected) => {
    const response = await post(name);
    expect(response.status).toBe(200);
    expect(servers[name]!.requests[0]!.headers['x-api-key']).toBe(expected);
    expect(servers[name]!.requests[0]!.headers.authorization).toBeUndefined();
  });

  it('answers a missing per user credential without calling the upstream', async () => {
    const response = await post('user_missing');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ jsonrpc: '2.0', id: 2, result: { isError: true, content: [{ type: 'text', text: expect.stringContaining(`${issuer}/tokens`) }] } });
    expect(servers.user_missing!.requests).toHaveLength(0);
  });

  it('lets the connector initialize and list tools without a credential', async () => {
    const init = await post('user_missing', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    expect(init.status).toBe(200);
    expect(init.body.result.instructions).toContain(`${issuer}/tokens`);
    expect(init.headers['mcp-session-id']).toBeUndefined();
    const list = await post('user_missing', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(list.body.result).toEqual({ tools: [] });
    const get = await request(app.getHttpServer()).get('/mcp/user_missing').set('Authorization', `Bearer ${tokens.user_missing}`).set('Accept', 'text/event-stream');
    expect(get.status).toBe(405);
    expect(servers.user_missing!.requests).toHaveLength(0);
  });

  it('treats a credential moved to another upstream as missing', async () => {
    await db.query(
      "INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) SELECT user_id, 'user_missing', credential, key_version FROM user_credentials WHERE upstream_name = 'user_bearer'",
    );
    try {
      const response = await post('user_missing');
      expect(response.body.result.isError).toBe(true);
      expect(servers.user_missing!.requests).toHaveLength(0);
    } finally {
      await db.query("DELETE FROM user_credentials WHERE upstream_name = 'user_missing'");
    }
  });

  it('passes a request body larger than 100kb', async () => {
    const big = { ...call, params: { name: 'echo', arguments: { text: 'x'.repeat(500_000) } } };
    const response = await post('shared_bearer', big);
    expect(response.status).toBe(200);
    expect(response.body.result.content[0].text).toHaveLength(500_000);
  });
});
