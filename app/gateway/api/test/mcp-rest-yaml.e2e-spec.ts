import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { sealCredential } from '../src/crypto/credential-box.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { describeDb, testConfig } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const accept = 'application/json, text/event-stream';

describeDb('hand written YAML tools with an API key', () => {
  let app: INestApplication;
  let db: DataSource;
  let api: Server;
  let token: string;
  const seen: { method?: string; url?: string; headers: IncomingMessage['headers']; body: string }[] = [];

  beforeAll(async () => {
    api = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body });
        res.statusCode = req.url?.startsWith('/v1/notes/404') ? 404 : 200;
        res.end(res.statusCode === 404 ? '{"error":"no such note"}' : '{"id":1}');
      });
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    const config = await testConfig(issuer, [
      {
        name: 'notes',
        type: 'rest',
        url: `http://127.0.0.1:${(api.address() as AddressInfo).port}/v1`,
        auth_type: 'api_key',
        auth_header: 'X-Api-Key',
        rest_config: {
          tools: [
            { name: 'get_note', description: 'Reads one note', method: 'GET', path: '/notes/{id}', parameters: [{ name: 'id', in: 'path', type: 'integer' }] },
            { name: 'add_note', method: 'POST', path: '/notes', parameters: [{ name: 'text', in: 'body', required: true }] },
          ],
        },
      },
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app, config.env);
    await app.init();
    db = app.get(DataSource);
    await db.query('DELETE FROM users');
    const admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
    await readyUser(admin, 'alice@example.com');
    await admin.grant('alice@example.com', 'notes');
    const userId = (await db.query("SELECT id FROM users WHERE username = 'alice@example.com'"))[0].id;
    await db.query('INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) VALUES (?, ?, ?, 1)', [userId, 'notes', sealCredential(config.env.encryptionKey, userId, 'notes', 'alice-key')]);
    token = await app.get(AccessTokenIssuer).issue({ userId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/notes`, scope: undefined });
  });

  afterAll(async () => {
    await db?.query('DELETE FROM users');
    await app?.close();
    api?.closeAllConnections();
    await new Promise<void>((resolve) => (api ? api.close(() => resolve()) : resolve()));
  });

  const post = (body: unknown): request.Test => request(app.getHttpServer()).post('/mcp/notes').set('Authorization', `Bearer ${token}`).set('Accept', accept).send(body as object);

  it('lists the YAML tools', async () => {
    const response = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(response.body.result.tools.map((t: { name: string }) => t.name)).toEqual(['get_note', 'add_note']);
    expect(response.body.result.tools[0]).toMatchObject({ description: 'Reads one note', annotations: { readOnlyHint: true }, inputSchema: { required: ['id'] } });
  });

  it('calls the API with the user API key in its header', async () => {
    seen.length = 0;
    const response = await post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_note', arguments: { text: 'hi' } } });
    expect(response.body.result).toEqual({ content: [{ type: 'text', text: '{"id":1}' }] });
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/notes', body: '{"text":"hi"}' });
    expect(seen[0]!.headers['x-api-key']).toBe('alice-key');
    expect(seen[0]!.headers.authorization).toBeUndefined();
  });

  it('returns an API error as a tool error with the status', async () => {
    const response = await post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_note', arguments: { id: 404 } } });
    expect(response.body.result).toEqual({ isError: true, content: [{ type: 'text', text: 'HTTP 404 Not Found: {"error":"no such note"}' }] });
  });

  it('serves an edited tool list on the next request without a restart', async () => {
    await db.query(
      "UPDATE upstreams SET rest_config = ?, updated_at = NOW(3) + INTERVAL 1 SECOND WHERE name = 'notes'",
      [JSON.stringify({ tools: [{ name: 'list_notes', method: 'GET', path: '/notes' }] })],
    );
    const response = await post({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
    expect(response.body.result.tools.map((t: { name: string }) => t.name)).toEqual(['list_notes']);
  });
});
