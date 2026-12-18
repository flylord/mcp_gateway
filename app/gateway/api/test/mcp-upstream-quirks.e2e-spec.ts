import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { UPSTREAM_AUTHORIZATION } from '../src/mcp/upstream-authorization.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig, resetUsers, giveUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } };
const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } };
const basic = `Basic ${Buffer.from('editor:app pass word').toString('base64')}`;
const credentials: Record<string, string> = { b2b: 'Bearer b2b-user', ponude: 'Bearer ponude-read', project_manager: 'Bearer pm-user', 'djia-builder': basic };
const names = Object.keys(credentials);

describeDb('known upstream quirks through the proxy', () => {
  let app: INestApplication;
  let db: DataSource;
  let base: string;
  const fakes: Record<string, FakeMcpServer> = {};
  let tokenFor: (name: string) => string;

  beforeAll(async () => {
    fakes.b2b = await startFakeMcpServer({ sessions: false, requiredHost: true, requiredAuthorization: credentials.b2b });
    fakes.ponude = await startFakeMcpServer({ sessions: false, requiredAuthorization: credentials.ponude });
    fakes.project_manager = await startFakeMcpServer({ sessions: true, rejectOrigin: true, responseMode: 'sse', requiredAuthorization: credentials.project_manager });
    fakes['djia-builder'] = await startFakeMcpServer({ sessions: false, rejectOrigin: true, requiredAuthorization: basic });
    const urls = Object.fromEntries(names.map((name) => [name, fakes[name]!.url]));
    const config = await testConfig(issuer, names, urls);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(UPSTREAM_AUTHORIZATION)
      .useValue({ authorization: async (upstream: { name: string }) => ({ kind: 'ok', header: { name: 'Authorization', value: credentials[upstream.name] } }) })
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    db = app.get(DataSource);
    await resetUsers(db);
    const admin = new UserAdmin(db, { encryptionKey: Buffer.alloc(32), issuer });
    await readyUser(admin, 'alice@example.com');
    for (const name of names) await giveUpstream(db, 'alice@example.com', name);
    const userId = (await db.query("SELECT id FROM users WHERE username = 'alice@example.com'"))[0].id;
    const tokens: Record<string, string> = {};
    for (const name of names) {
      tokens[name] = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
    }
    tokenFor = (name) => `Bearer ${tokens[name]}`;
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
    await Promise.all(Object.values(fakes).map((fake) => fake.close()));
  });

  const post = (name: string, body: object) =>
    request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', tokenFor(name)).set('Origin', 'https://chatgpt.com').set('Accept', accept).send(body);

  it.each(['b2b', 'ponude'])('%s: stateless bearer call with the upstream own Host header', async (name) => {
    const response = await post(name, call);
    expect(response.status).toBe(200);
    expect(response.body.result.content[0].text).toBe('hi');
    expect(fakes[name]!.requests.at(-1)!.headers.host).toBe(new URL(fakes[name]!.url).host);
  });

  it('djia-builder: POST with Basic credentials passes, Origin never reaches it, GET gets 405', async () => {
    const response = await post('djia-builder', call);
    expect(response.status).toBe(200);
    expect(fakes['djia-builder']!.requests.at(-1)!.headers.authorization).toBe(basic);
    const get = await request(app.getHttpServer()).get('/mcp/djia-builder').set('Authorization', tokenFor('djia-builder')).set('Accept', 'text/event-stream');
    expect(get.status).toBe(405);
  });

  it('project_manager: session id carried on POST and GET, SSE replies relayed, foreign Origin stripped', async () => {
    const initialized = await post('project_manager', init);
    expect(initialized.status).toBe(200);
    const sessionId = initialized.headers['mcp-session-id'] as string;
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);
    const listed = await request(app.getHttpServer()).post('/mcp/project_manager').set('Authorization', tokenFor('project_manager')).set('Origin', 'https://chatgpt.com').set('Mcp-Session-Id', sessionId).set('Accept', accept).send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    expect(listed.status).toBe(200);
    expect(listed.text).toContain('"echo"');
    const controller = new AbortController();
    const stream = await fetch(`${base}/mcp/project_manager`, { headers: { authorization: tokenFor('project_manager'), 'mcp-session-id': sessionId, accept: 'text/event-stream' }, signal: controller.signal });
    expect(stream.status).toBe(200);
    await fakes.project_manager!.waitForStream(sessionId);
    controller.abort();
  });
});
