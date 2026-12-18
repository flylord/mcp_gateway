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
const accept = 'application/json, text/event-stream';
const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } });

describeDb('tool call rate limit', () => {
  let app: INestApplication;
  let db: DataSource;
  let server: FakeMcpServer;
  const tokens: Record<string, string> = {};

  const upstreamOf = (user: string): string => user.split('@')[0]!;

  beforeAll(async () => {
    process.env.TEST_RATE_BEARER = 'shared-token';
    server = await startFakeMcpServer({ sessions: false });
    const config = await testConfig(issuer, ['alice', 'bob'].map((name) => ({ name, url: server.url, secret: 'shared-token' })));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await resetUsers(db);
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
    for (const name of ['alice@example.com', 'bob@example.com']) {
      await readyUser(admin, name);
      await giveUpstream(db, name, upstreamOf(name));
      const userId = (await db.query('SELECT id FROM users WHERE username = ?', [name]))[0].id;
      tokens[name] = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${upstreamOf(name)}`, scope: undefined });
    }
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
    await server?.close();
  });

  const post = (user: string, body: unknown) =>
    request(app.getHttpServer()).post(`/mcp/${upstreamOf(user)}`).set('Authorization', `Bearer ${tokens[user]}`).set('Accept', accept).send(body as object);

  it('allows 60 tool calls per minute, counts batches, ignores other methods and answers 429 after that', async () => {
    const batch = await post('alice@example.com', [call(1), call(2), { jsonrpc: '2.0', id: 3, method: 'tools/list' }]);
    expect(batch.status).not.toBe(429);
    expect(server.requests).toHaveLength(1);
    for (let i = 0; i < 58; i++) expect((await post('alice@example.com', call(10 + i))).status).toBe(200);
    expect((await post('alice@example.com', { jsonrpc: '2.0', id: 99, method: 'tools/list' })).status).toBe(200);
    server.reset();
    const over = await post('alice@example.com', call(100));
    expect(over.status).toBe(429);
    expect(over.body.error).toBe('rate_limited');
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect(server.requests).toHaveLength(0);
    expect((await post('alice@example.com', { jsonrpc: '2.0', id: 101, method: 'tools/list' })).status).toBe(200);
    expect((await post('bob@example.com', call(1))).status).toBe(200);
  });
});
