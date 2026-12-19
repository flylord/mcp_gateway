import { createServer } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig, resetUsers, giveUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const secretArgument = 'argument-secret-4711';

describeDb('connection log', () => {
  let app: INestApplication;
  let db: DataSource;
  let server: FakeMcpServer;
  let userId: number;

  beforeAll(async () => {
    server = await startFakeMcpServer({ sessions: false, requiredAuthorization: 'Bearer upstream-secret-token' });
    const probe = createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => probe.once('listening', resolve));
    const closedPort = (probe.address() as { port: number }).port;
    await new Promise((resolve) => probe.close(resolve));
    const config = await testConfig(issuer, [
      { name: 'up', url: server.url, secret: 'upstream-secret-token' },
      { name: 'down', url: `http://127.0.0.1:${closedPort}/mcp`, secret: 'upstream-secret-token' },
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await resetUsers(db);
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
    await readyUser(admin, 'alice@example.com');
    for (const name of ['up', 'down']) await giveUpstream(db, 'alice@example.com', name);
    userId = (await db.query('SELECT id FROM users WHERE username = ?', ['alice@example.com']))[0].id;
  });

  afterAll(async () => {
    await db?.query('DELETE FROM connection_log');
    if (db) await resetUsers(db);
    await app?.close();
    await server?.close();
  });

  beforeEach(() => db.query('DELETE FROM connection_log'));

  const post = async (name: string) => {
    const token = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
    return request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', `Bearer ${token}`).set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'echo', arguments: { text: secretArgument } } });
  };
  const rows = async (): Promise<Record<string, unknown>[]> => {
    for (let i = 0; i < 50; i++) {
      const r = await db.query('SELECT * FROM connection_log ORDER BY id');
      if (r.length > 0) return r;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return [];
  };

  it('stores a relayed request with its body and headers, credentials redacted', async () => {
    expect((await post('up')).status).toBe(200);
    const [row, ...rest] = await rows();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ upstream: 'up', user_id: userId, method: 'POST', rpc: 'tools/call', tool: 'echo', http_status: 200, interrupted: 0, result: null, error: null });
    expect(JSON.parse(row!.request_body as string)).toMatchObject({ method: 'tools/call', params: { arguments: { text: secretArgument } } });
    const headers = JSON.parse(row!.request_headers as string) as Record<string, string>;
    expect(headers).toMatchObject({ authorization: '[redacted]', accept: 'application/json, text/event-stream' });
    expect(JSON.stringify(row)).not.toContain('Bearer');
    expect(JSON.stringify(row)).not.toContain('upstream-secret-token');
  });

  it('stores why an upstream was unreachable', async () => {
    expect((await post('down')).status).toBe(502);
    const [row] = await rows();
    expect(row).toMatchObject({ upstream: 'down', http_status: 502, result: 'upstream_unavailable' });
    expect(row!.error).toContain('ECONNREFUSED');
  });
});
