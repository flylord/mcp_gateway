import { createHash } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { AUTH_CODE_STORE, type AuthCodeStore } from '../src/oauth/auth-codes.js';
import { AuthorizationService } from '../src/oauth/authorize.js';
import { CLIENT_METADATA_FETCHER } from '../src/oauth/client-metadata.provider.js';
import { describeDb, testConfig, resetUsers, giveUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const clientId = 'https://chatgpt.com/oauth/abc/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const query = {
  response_type: 'code',
  client_id: clientId,
  redirect_uri: redirectUri,
  state: 'xyz',
  code_challenge: createHash('sha256').update('v'.repeat(43)).digest('base64url'),
  code_challenge_method: 'S256',
  resource: `${issuer}/mcp/b2b`,
};

describeDb('GET /authorize', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: UserAdmin;

  async function userId(username: string): Promise<number> {
    const rows: { id: number }[] = await db.query('SELECT id FROM users WHERE username = ?', [username]);
    return rows[0]!.id;
  }

  async function loginRequest(): Promise<string> {
    const response = await request(app.getHttpServer()).get('/authorize').query(query);
    return new URL(response.headers.location!).searchParams.get('request')!;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(await testConfig(issuer, ['b2b']))] })
      .overrideProvider(CLIENT_METADATA_FETCHER)
      .useValue(
        async (): Promise<Response> =>
          new Response(JSON.stringify({ client_id: clientId, redirect_uris: [redirectUri] }), {
            headers: { 'content-type': 'application/json' },
          }),
      )
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    admin = new UserAdmin(db, { encryptionKey: Buffer.alloc(32), issuer });
  });

  beforeEach(async () => {
    await resetUsers(db);
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
  });

  it('redirects to login, then the owner gets a single use code stored by hash', async () => {
    await readyUser(admin, 'alice@example.com');
    await giveUpstream(db, 'alice@example.com', 'b2b');
    const response = await request(app.getHttpServer()).get('/authorize').query(query);
    expect(response.status).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    const login = new URL(response.headers.location!);
    expect(`${login.origin}${login.pathname}`).toBe(`${issuer}/login`);
    const location = new URL(await app.get(AuthorizationService).complete(login.searchParams.get('request')!, { id: await userId('alice@example.com'), username: 'alice@example.com' }));
    const code = location.searchParams.get('code')!;
    expect(code).toBeTruthy();
    const [row] = await db.query('SELECT code_hash, TIMESTAMPDIFF(SECOND, created_at, expires_at) AS ttl FROM auth_codes');
    expect(row.code_hash).toBe(createHash('sha256').update(code).digest('hex'));
    expect(Number(row.ttl)).toBe(60);
    const codes = app.get<AuthCodeStore>(AUTH_CODE_STORE);
    expect(await codes.consume(code)).toMatchObject({ userId: await userId('alice@example.com'), resource: query.resource, codeChallenge: query.code_challenge });
    expect(await codes.consume(code)).toBeUndefined();
    expect(location.searchParams.get('state')).toBe('xyz');
    expect(location.searchParams.get('iss')).toBe(issuer);
  });

  it('denies a user who does not own the upstream', async () => {
    await readyUser(admin, 'bob@example.com');
    const location = new URL(await app.get(AuthorizationService).complete(await loginRequest(), { id: await userId('bob@example.com'), username: 'bob@example.com' }));
    expect(location.searchParams.get('error')).toBe('access_denied');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('rejects an expired code', async () => {
    await readyUser(admin, 'alice@example.com');
    await giveUpstream(db, 'alice@example.com', 'b2b');
    const location = new URL(await app.get(AuthorizationService).complete(await loginRequest(), { id: await userId('alice@example.com'), username: 'alice@example.com' }));
    await db.query('UPDATE auth_codes SET expires_at = NOW(3) - INTERVAL 1 SECOND');
    expect(await app.get<AuthCodeStore>(AUTH_CODE_STORE).consume(location.searchParams.get('code')!)).toBeUndefined();
  });

  it('redirects protocol errors to the client with iss', async () => {
    const response = await request(app.getHttpServer())
      .get('/authorize')
      .query({ ...query, code_challenge_method: 'plain' });
    expect(response.status).toBe(302);
    const location = new URL(response.headers.location!);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('iss')).toBe(issuer);
  });

  it('answers an unverified redirect_uri with 400 and iss', async () => {
    const response = await request(app.getHttpServer())
      .get('/authorize')
      .query({ ...query, redirect_uri: 'https://evil.example/cb' });
    expect(response.status).toBe(400);
    expect(response.headers.location).toBeUndefined();
    expect(response.body).toMatchObject({ error: 'invalid_request', iss: issuer });
  });
});
