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
const names = ['plain', 'session', 'sse', 'down', 'slow', 'locked'];
const timeoutMs = 300;
const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } };

describeDb('/mcp/<name> proxy', () => {
  let app: INestApplication;
  let db: DataSource;
  let plain: FakeMcpServer;
  let session: FakeMcpServer;
  let sse: FakeMcpServer;
  let slow: FakeMcpServer;
  let locked: FakeMcpServer;
  let base: string;
  let tokenFor: (name: string) => string;

  beforeAll(async () => {
    plain = await startFakeMcpServer({ sessions: false });
    session = await startFakeMcpServer({ sessions: true });
    sse = await startFakeMcpServer({ sessions: false, responseMode: 'sse', requiredAuthorization: 'Bearer upstream-secret' });
    slow = await startFakeMcpServer({ sessions: false, headerDelayMs: 5000 });
    locked = await startFakeMcpServer({ sessions: false, requiredAuthorization: 'Bearer something-else' });
    const config = await testConfig(issuer, names, { plain: plain.url, session: session.url, sse: sse.url, down: 'http://127.0.0.1:1/mcp', slow: slow.url, locked: locked.url });
    config.env.upstreamTimeoutMs = timeoutMs;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(UPSTREAM_AUTHORIZATION)
      .useValue({ authorization: async (upstream: { name: string }) => (upstream.name === 'sse' ? { kind: 'ok', header: { name: 'Authorization', value: 'Bearer upstream-secret' } } : { kind: 'ok', header: { name: 'Authorization', value: 'Bearer other' } }) })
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

  beforeEach(() => {
    plain.reset();
    session.reset();
    sse.reset();
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
    await Promise.all([plain?.close(), session?.close(), sse?.close(), slow?.close(), locked?.close()]);
  });

  it('forwards a stateless JSON request byte for byte and never the gateway token or Origin', async () => {
    const raw = '{"jsonrpc":"2.0",  "id":2,"method":"tools/call","params":{"name":"echo","arguments":{"text":"hi"}}}';
    const response = await request(app.getHttpServer())
      .post('/mcp/plain')
      .set('Authorization', tokenFor('plain'))
      .set('Origin', 'https://chatgpt.com')
      .set('Accept', accept)
      .set('Mcp-Protocol-Version', '2025-06-18')
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body).toEqual({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'hi' }] } });
    const forwarded = plain.requests[0]!;
    expect(forwarded.body).toEqual(JSON.parse(raw));
    expect(forwarded.headers.authorization).toBe('Bearer other');
    expect(forwarded.headers.origin).toBeUndefined();
    expect(forwarded.headers['mcp-protocol-version']).toBe('2025-06-18');
    expect(forwarded.headers.accept).toBe(accept);
  });

  it('passes modern discovery and tool headers through for upstream validation', async () => {
    for (const method of ['server/discover', 'tools/call']) {
      const params = {
        _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} },
        ...(method === 'tools/call' ? { name: 'echo', arguments: { text: 'hi' } } : {}),
      };
      const post = request(app.getHttpServer()).post('/mcp/plain')
        .set('Authorization', tokenFor('plain')).set('Accept', accept)
        .set('Mcp-Protocol-Version', '2026-07-28').set('Mcp-Method', method);
      if (method === 'tools/call') post.set('Mcp-Name', 'echo');
      await post.send({ jsonrpc: '2.0', id: 1, method, params });
      const forwarded = plain.requests.at(-1)!;
      expect(forwarded.headers['mcp-method']).toBe(method);
      expect(forwarded.headers['mcp-name']).toBe(method === 'tools/call' ? 'echo' : undefined);
      expect(forwarded.headers['mcp-protocol-version']).toBe('2026-07-28');
      expect(forwarded.body).toMatchObject({ method, params });
    }
  });

  it('passes the upstream status through for a GET on a stateless upstream', async () => {
    const response = await request(app.getHttpServer()).get('/mcp/plain').set('Authorization', tokenFor('plain')).set('Accept', 'text/event-stream');
    expect(response.status).toBe(405);
  });

  it('relays an SSE reply and sends the upstream credential instead of the gateway token', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/sse').set('Authorization', tokenFor('sse')).set('Accept', accept).send(call);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.headers['x-accel-buffering']).toBe('no');
    expect(response.text).toContain('"text":"hi"');
    expect(sse.requests[0]!.headers.authorization).toBe('Bearer upstream-secret');
  });

  it('carries Mcp-Session-Id both ways, streams GET events live and ends the session with DELETE', async () => {
    const initialized = await request(app.getHttpServer()).post('/mcp/session').set('Authorization', tokenFor('session')).set('Accept', accept).send(init);
    expect(initialized.status).toBe(200);
    const sessionId = initialized.headers['mcp-session-id'] as string;
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    const listed = await request(app.getHttpServer()).post('/mcp/session').set('Authorization', tokenFor('session')).set('Mcp-Session-Id', sessionId).set('Accept', accept).send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    expect(listed.body.result.tools[0].name).toBe('echo');
    expect(session.requests[1]!.headers['mcp-session-id']).toBe(sessionId);

    const controller = new AbortController();
    const stream = await fetch(`${base}/mcp/session`, {
      headers: { authorization: tokenFor('session'), 'mcp-session-id': sessionId, accept: 'text/event-stream', 'last-event-id': '4' },
      signal: controller.signal,
    });
    expect(stream.status).toBe(200);
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    await session.waitForStream(sessionId);
    expect(session.requests.at(-1)!.headers['last-event-id']).toBe('4');
    await new Promise((resolve) => setTimeout(resolve, timeoutMs * 2));
    session.notify(sessionId, { jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    const reader = stream.body!.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain('notifications/tools/list_changed');

    const deleted = await request(app.getHttpServer()).delete('/mcp/session').set('Authorization', tokenFor('session')).set('Mcp-Session-Id', sessionId);
    expect(deleted.status).toBe(200);
    expect((await reader.read()).done).toBe(true);
    controller.abort();

    const after = await request(app.getHttpServer()).post('/mcp/session').set('Authorization', tokenFor('session')).set('Mcp-Session-Id', sessionId).set('Accept', accept).send(call);
    expect(after.status).toBe(404);
  });

  it('returns 502 without upstream details when the upstream is unreachable', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/down').set('Authorization', tokenFor('down')).set('Accept', accept).send(call);
    expect(response.status).toBe(502);
    expect(response.text).not.toContain('127.0.0.1');
  });

  it('returns 504 without upstream details when the upstream sends no headers in time', async () => {
    const started = Date.now();
    const response = await request(app.getHttpServer()).post('/mcp/slow').set('Authorization', tokenFor('slow')).set('Accept', accept).send(call);
    expect(response.status).toBe(504);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(response.text).not.toContain('127.0.0.1');
  });

  it('turns an upstream 401 into a 502 credential error instead of a new OAuth challenge', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/locked').set('Authorization', tokenFor('locked')).set('Accept', accept).send(call);
    expect(response.status).toBe(502);
    expect(response.body.error).toBe('upstream_credential_rejected');
    expect(response.headers['www-authenticate']).toBeUndefined();
    expect(response.text).not.toContain('127.0.0.1');
  });
});
