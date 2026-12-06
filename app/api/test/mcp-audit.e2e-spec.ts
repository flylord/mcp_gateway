import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig } from './support/test-config.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';
const secretArgument = 'argument-secret-4711';
const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'echo', arguments: { text: secretArgument } } });

describeDb('audit log', () => {
  let app: INestApplication;
  let db: DataSource;
  let server: FakeMcpServer;
  let token: string;
  let userId: number;

  beforeAll(async () => {
    process.env.TEST_AUDIT_BEARER = 'upstream-secret-token';
    server = await startFakeMcpServer({ sessions: false, requiredAuthorization: 'Bearer upstream-secret-token' });
    const config = await testConfig(issuer, ['up', 'nocred', 'down'], { up: server.url, nocred: server.url, down: 'http://127.0.0.1:1/mcp' });
    config.upstreams = config.upstreams.map((u) => ({
      ...u,
      auth: u.name === 'nocred' ? { type: 'bearer', mode: 'per_user' } : { type: 'bearer', mode: 'shared', secretEnv: 'TEST_AUDIT_BEARER' },
    })) as typeof config.upstreams;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await db.query('DELETE FROM audit_log');
    await db.query('DELETE FROM users');
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer, upstreams: ['up', 'nocred', 'down'] });
    await admin.createUser('alice');
    for (const name of ['up', 'nocred', 'down']) await admin.grant('alice', name);
    userId = (await db.query('SELECT id FROM users WHERE username = ?', ['alice']))[0].id;
    token = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/up`, scope: undefined });
  });

  afterAll(async () => {
    await db?.query('DELETE FROM audit_log');
    await db?.query('DELETE FROM users');
    await app?.close();
    await server?.close();
  });

  const tokenFor = (name: string) =>
    app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
  const post = async (name: string, body: unknown) =>
    request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', `Bearer ${name === 'up' ? token : await tokenFor(name)}`).set('Accept', accept).send(body as object);
  const rows = async (): Promise<Record<string, unknown>[]> => {
    for (let i = 0; i < 50; i++) {
      const r = await db.query('SELECT * FROM audit_log ORDER BY id');
      if (r.length > 0) return r;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return [];
  };

  beforeEach(() => db.query('DELETE FROM audit_log'));

  it('logs user, upstream, tool, time, status and duration per tool call, never arguments, responses or tokens', async () => {
    const res = await post('up', call(1));
    expect(res.status).toBe(200);
    expect(res.text).toContain(secretArgument);
    const logged = await rows();
    expect(logged).toHaveLength(1);
    for (const row of logged) {
      expect(Object.keys(row).sort()).toEqual(['duration_ms', 'id', 'started_at', 'status', 'tool', 'upstream', 'user_id']);
      expect(row).toMatchObject({ user_id: userId, upstream: 'up', tool: 'echo', status: 'ok' });
      expect(row.started_at).toBeInstanceOf(Date);
      expect(Number(row.duration_ms)).toBeGreaterThanOrEqual(0);
    }
    const dump = JSON.stringify(logged);
    for (const secret of [secretArgument, 'upstream-secret-token', token, 'jsonrpc', 'result']) expect(dump).not.toContain(secret);
  });

  it('writes nothing for requests without tool calls', async () => {
    expect((await post('up', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await db.query('SELECT * FROM audit_log')).toHaveLength(0);
  });

  it('logs missing credentials and unreachable upstreams with a matching status', async () => {
    expect((await post('nocred', call(1))).status).toBe(200);
    expect(await rows()).toMatchObject([{ upstream: 'nocred', tool: 'echo', status: 'missing_credential' }]);
    await db.query('DELETE FROM audit_log');
    expect((await post('down', call(1))).status).toBe(502);
    expect(await rows()).toMatchObject([{ upstream: 'down', tool: 'echo', status: 'upstream_unavailable' }]);
  });

  it('keeps answering when the audit insert fails', async () => {
    await db.query('RENAME TABLE audit_log TO audit_log_off');
    try {
      const res = await post('up', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'echo', arguments: { text: 'x' } } });
      expect(res.status).toBe(200);
    } finally {
      await db.query('RENAME TABLE audit_log_off TO audit_log');
    }
  });
  it('logs rate limited tool calls', async () => {
    for (let i = 0; i < 58; i++) await post('up', call(10 + i));
    await db.query('DELETE FROM audit_log');
    expect((await post('up', call(100))).status).toBe(429);
    expect(await rows()).toMatchObject([{ upstream: 'up', tool: 'echo', status: 'rate_limited' }]);
  });

});
