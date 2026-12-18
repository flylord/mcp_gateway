import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { sealCredential } from '../src/crypto/credential-box.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { REST_TOOL_SOURCES, type RestToolContext, type RestToolSource } from '../src/rest/rest-tools.js';
import { describeDb, testConfig } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';
const seen: { args: unknown; ctx: RestToolContext }[] = [];
const stub: RestToolSource = {
  tools: (upstream) =>
    upstream.type !== 'rest'
      ? undefined
      : [
          {
            definition: { name: 'greet', description: 'Says hello', inputSchema: { type: 'object', properties: { who: { type: 'string' } } }, annotations: { readOnlyHint: true } },
            call: async (args, ctx) => {
              seen.push({ args, ctx });
              return { content: [{ type: 'text', text: `hello ${String(args.who)}` }] };
            },
          },
          {
            definition: { name: 'fail', inputSchema: { type: 'object' } },
            call: async () => {
              throw new Error('api down');
            },
          },
        ],
};

describeDb('rest upstream served by the gateway', () => {
  let app: INestApplication;
  let db: DataSource;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    const config = await testConfig(issuer, [
      { name: 'api', type: 'rest', url: 'https://api.test/v1' },
      { name: 'api_missing', type: 'rest', url: 'https://api.test/v1' },
      'other',
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(REST_TOOL_SOURCES)
      .useValue([stub])
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await db.query('DELETE FROM users');
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
    await readyUser(admin, 'alice@example.com');
    await admin.grant('alice@example.com', 'api');
    await admin.grant('alice@example.com', 'api_missing');
    const userId = (await db.query("SELECT id FROM users WHERE username = 'alice@example.com'"))[0].id;
    await db.query('INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) VALUES (?, ?, ?, 1)', [userId, 'api', sealCredential(config.env.encryptionKey, userId, 'api', 'alice-key')]);
    for (const name of ['api', 'api_missing', 'other']) {
      tokens[name] = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${name}`, scope: undefined });
    }
  });

  beforeEach(async () => {
    seen.length = 0;
    await db.query('DELETE FROM audit_log');
  });

  afterAll(async () => {
    await db?.query('DELETE FROM users');
    await app?.close();
  });

  const post = (body: unknown, name = 'api') =>
    request(app.getHttpServer()).post(`/mcp/${name}`).set('Authorization', `Bearer ${tokens[name]}`).set('Accept', accept).send(body as object);

  it('answers initialize without a session', async () => {
    const response = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    expect(response.status).toBe(200);
    expect(response.headers['mcp-session-id']).toBeUndefined();
    expect(response.body.result.serverInfo.name).toBe('api');
    expect(response.body.result.capabilities.tools).toBeDefined();
  });

  it('lists the tools of the source', async () => {
    const response = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(response.body.result.tools.map((t: { name: string }) => t.name)).toEqual(['greet', 'fail']);
    expect(response.body.result.tools[0].annotations).toEqual({ readOnlyHint: true });
  });

  it('calls a tool with the user credential and writes an audit row', async () => {
    const response = await post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'greet', arguments: { who: 'bob' } } });
    expect(response.body.result.content).toEqual([{ type: 'text', text: 'hello bob' }]);
    expect(seen[0]!.args).toEqual({ who: 'bob' });
    expect(seen[0]!.ctx.credential).toEqual({ name: 'Authorization', value: 'Bearer alice-key' });
    expect(seen[0]!.ctx.upstream.url).toBe('https://api.test/v1');
    await new Promise((r) => setTimeout(r, 50));
    const rows = await db.query('SELECT upstream, tool, status FROM audit_log');
    expect(rows).toEqual([{ upstream: 'api', tool: 'greet', status: 'ok' }]);
  });

  it('turns a thrown error and an unknown tool into tool errors', async () => {
    const failed = await post({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'fail', arguments: {} } });
    expect(failed.body.result).toEqual({ isError: true, content: [{ type: 'text', text: 'api down' }] });
    const unknown = await post({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope', arguments: {} } });
    expect(unknown.body.result.isError).toBe(true);
  });

  it('accepts notifications with 202', async () => {
    const response = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(response.status).toBe(202);
  });

  it('answers GET and DELETE with 405', async () => {
    for (const method of ['get', 'delete'] as const) {
      const response = await request(app.getHttpServer())[method]('/mcp/api').set('Authorization', `Bearer ${tokens.api}`).set('Accept', accept);
      expect(response.status).toBe(405);
      expect(response.headers.allow).toBe('POST');
    }
  });

  it('links to /tokens when the user has no credential', async () => {
    const response = await post({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'greet', arguments: {} } }, 'api_missing');
    expect(response.body.result.isError).toBe(true);
    expect(response.body.result.content[0].text).toContain(`${issuer}/tokens`);
    expect(seen).toEqual([]);
  });

  it('keeps the grant check', async () => {
    const response = await post({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, 'other');
    expect(response.status).toBe(403);
  });

  it('rejects a request without a token', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/api').set('Accept', accept).send({ jsonrpc: '2.0', id: 8, method: 'tools/list' });
    expect(response.status).toBe(401);
  });
});
