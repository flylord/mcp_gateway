import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { seal } from '../src/crypto/secret-box.js';
import { randomBytes } from 'node:crypto';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig, type UpstreamSeed, resetUsers, giveUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';
const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } };
const basic = (pair: string) => `Basic ${Buffer.from(pair).toString('base64')}`;

const auths: Record<string, Omit<UpstreamSeed, 'name'>> = {
  bearer: { auth_type: 'bearer', secret: 'owner-token' },
  basic: { auth_type: 'basic', secret: 'wpadmin:abcd efgh ijkl' },
  missing: { auth_type: 'bearer' },
  key: { auth_type: 'api_key', auth_header: 'X-Api-Key', secret: 'owner-key' },
  wrong_key: { auth_type: 'bearer', secret: 'unused' },
  removed: { auth_type: 'bearer', secret: 'owner-token' },
  foreign: { auth_type: 'bearer', secret: 'bob-token' },
};
const names = Object.keys(auths);

describeDb('upstream credential injection', () => {
  let app: INestApplication;
  let db: DataSource;
  const servers: Record<string, FakeMcpServer> = {};
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    for (const name of names) servers[name] = await startFakeMcpServer({ sessions: false });
    const config = await testConfig(issuer, names.map((name) => ({ name, url: servers[name]!.url, ...auths[name] })));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await resetUsers(db);
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
    await readyUser(admin, 'alice@example.com');
    await readyUser(admin, 'bob@example.com');
    for (const name of names) {
      await giveUpstream(db, name === 'foreign' ? 'bob@example.com' : 'alice@example.com', name);
    }
    const userId = (await db.query("SELECT id FROM users WHERE username = 'alice@example.com'"))[0].id;
    for (const name of names) {
      tokens[name] = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
    }
  });

  beforeEach(() => Object.values(servers).forEach((s) => s.reset()));

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
    await Promise.all(Object.values(servers).map((s) => s.close()));
  });

  const post = (name: string, body: unknown = call) =>
    request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', `Bearer ${tokens[name]}`).set('Accept', accept).send(body as object);

  it.each([
    ['bearer', 'Bearer owner-token'],
    ['basic', basic('wpadmin:abcd efgh ijkl')],
  ])('sends the owner stored %s credential to the upstream instead of the gateway token', async (name, expected) => {
    const response = await post(name);
    expect(response.status).toBe(200);
    expect(servers[name]!.requests[0]!.headers.authorization).toBe(expected);
  });

  it('sends the API key in its configured header and no Authorization', async () => {
    const response = await post('key');
    expect(response.status).toBe(200);
    expect(servers.key!.requests[0]!.headers['x-api-key']).toBe('owner-key');
    expect(servers.key!.requests[0]!.headers.authorization).toBeUndefined();
  });

  it('refuses a user who does not own the upstream', async () => {
    const response = await post('foreign');
    expect(response.status).toBe(403);
    expect(response.body.error).toBe('forbidden');
    expect(servers.foreign!.requests).toHaveLength(0);
  });

  it('answers a NULL secret with a tool error without calling the upstream', async () => {
    const response = await post('missing');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      jsonrpc: '2.0',
      id: 2,
      result: { isError: true, content: [{ type: 'text', text: 'No credential is stored for the MCP server "missing". Enter it in the admin app, then try again.' }] },
    });
    expect(servers.missing!.requests).toHaveLength(0);
  });

  it('lets the connector initialize and list tools without a credential', async () => {
    const init = await post('missing', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    expect(init.status).toBe(200);
    expect(init.body.result.instructions).toContain('Enter it in the admin app');
    expect(init.headers['mcp-session-id']).toBeUndefined();
    const list = await post('missing', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(list.body.result).toEqual({ tools: [] });
    const get = await request(app.getHttpServer()).get('/mcp/missing').set('Authorization', `Bearer ${tokens.missing}`).set('Accept', 'text/event-stream');
    expect(get.status).toBe(405);
    expect(servers.missing!.requests).toHaveLength(0);
  });

  it('passes a request body larger than 100kb', async () => {
    const big = { ...call, params: { name: 'echo', arguments: { text: 'x'.repeat(500_000) } } };
    const response = await post('bearer', big);
    expect(response.status).toBe(200);
    expect(response.body.result.content[0].text).toHaveLength(500_000);
  });

  it('answers a secret sealed with another key as missing, without calling the upstream', async () => {
    await db.query("UPDATE upstreams SET secret = ? WHERE name = 'wrong_key'", [seal(randomBytes(32), Buffer.from('x'))]);
    const response = await post('wrong_key');
    expect(response.status).toBe(200);
    expect(response.body.result.isError).toBe(true);
    expect(servers.wrong_key!.requests).toHaveLength(0);
  });

  it('returns 404 once the upstream is deleted', async () => {
    expect((await post('removed')).status).toBe(200);
    await db.query("DELETE FROM upstreams WHERE name = 'removed'");
    expect((await post('removed')).status).toBe(404);
  });
});
