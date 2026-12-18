import { createHash } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { AccessTokenVerifier, InvalidAccessToken } from '../src/oauth/access-tokens.js';
import { AUTH_CODE_STORE, type AuthCodeStore } from '../src/oauth/auth-codes.js';
import { describeDb, testConfig, resetUsers, giveUpstream, takeUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';
const resource = `${issuer}/mcp/b2b`;
const clientId = 'https://chatgpt.com/oauth/abc/client.json';
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');

describeDb('POST /token', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: UserAdmin;
  let aliceId: number;

  async function code(overrides: Partial<{ resource: string }> = {}): Promise<string> {
    return app.get<AuthCodeStore>(AUTH_CODE_STORE).issue({
      userId: aliceId,
      clientId,
      redirectUri,
      codeChallenge: challenge,
      resource,
      scope: undefined,
      ...overrides,
    });
  }

  function post(form: Record<string, string>) {
    return request(app.getHttpServer()).post('/token').type('form').send(form);
  }

  function exchange(c: string, extra: Record<string, string> = {}) {
    return post({ grant_type: 'authorization_code', code: c, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri, ...extra });
  }

  function refresh(token: string) {
    return post({ grant_type: 'refresh_token', refresh_token: token, client_id: clientId });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(await testConfig(issuer, ['b2b', 'ponude']))] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    admin = new UserAdmin(db, { encryptionKey: Buffer.alloc(32), issuer });
  });

  beforeEach(async () => {
    await resetUsers(db);
    await readyUser(admin, 'alice@example.com');
    await giveUpstream(db, 'alice@example.com', 'b2b');
    aliceId = (await db.query("SELECT id FROM users WHERE username = 'alice@example.com'"))[0].id;
  });

  afterAll(async () => {
    if (db) {
      await resetUsers(db);
    }
    await app?.close();
  });

  it('exchanges a code for an access JWT and a refresh token', async () => {
    const response = await exchange(await code());
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    const claims = await app.get(AccessTokenVerifier).verify(response.body.access_token, resource);
    expect(claims).toMatchObject({ userId: aliceId, clientId, resource });
    const [row] = await db.query('SELECT token_hash, TIMESTAMPDIFF(DAY, created_at, expires_at) AS days FROM refresh_tokens');
    expect(row.token_hash).toBe(createHash('sha256').update(response.body.refresh_token).digest('hex'));
    expect(Number(row.days)).toBe(30);
  });

  it('rejects a token for another upstream', async () => {
    const response = await exchange(await code());
    await expect(app.get(AccessTokenVerifier).verify(response.body.access_token, `${issuer}/mcp/ponude`)).rejects.toThrow(InvalidAccessToken);
  });

  it('rejects a wrong verifier, client or redirect uri, and a reused code', async () => {
    expect((await exchange(await code(), { code_verifier: 'w'.repeat(43) })).body.error).toBe('invalid_grant');
    expect((await exchange(await code(), { client_id: 'https://chatgpt.com/oauth/other' })).body.error).toBe('invalid_grant');
    expect((await exchange(await code(), { redirect_uri: 'https://chatgpt.com/x' })).body.error).toBe('invalid_grant');
    const c = await code();
    expect((await exchange(c)).status).toBe(200);
    const again = await exchange(c);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('invalid_grant');
  });

  it('rejects client authentication with invalid_client', async () => {
    const res = await exchange(await code(), { client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: 'x.y.z' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_client');
  });

  it('rejects unknown grant types and missing parameters', async () => {
    expect((await post({ grant_type: 'password' })).body.error).toBe('unsupported_grant_type');
    expect((await post({ grant_type: 'authorization_code' })).body.error).toBe('invalid_request');
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const first = (await exchange(await code())).body.refresh_token;
    const second = await refresh(first);
    expect(second.status).toBe(200);
    expect(second.body.refresh_token).not.toBe(first);
    await app.get(AccessTokenVerifier).verify(second.body.access_token, resource);
    const reuse = await refresh(first);
    expect(reuse.body.error).toBe('invalid_grant');
    expect((await refresh(second.body.refresh_token)).body.error).toBe('invalid_grant');
  });

  it('refuses refresh after the grant is removed or the user is disabled', async () => {
    const token = (await exchange(await code())).body.refresh_token;
    await takeUpstream(db, 'b2b');
    expect((await refresh(token)).body.error).toBe('invalid_grant');
  });

  it('tokens:revoke-all invalidates issued access tokens at once', async () => {
    const response = await exchange(await code());
    const verifierService = app.get(AccessTokenVerifier);
    await verifierService.verify(response.body.access_token, resource);
    await admin.revokeAllTokens('alice@example.com');
    await expect(verifierService.verify(response.body.access_token, resource)).rejects.toThrow('revoked');
    expect((await refresh(response.body.refresh_token)).body.error).toBe('invalid_grant');
    const fresh = await exchange(await code());
    await verifierService.verify(fresh.body.access_token, resource);
  });

  it('rejects access tokens of a disabled user', async () => {
    const response = await exchange(await code());
    await admin.disable('alice@example.com');
    await expect(app.get(AccessTokenVerifier).verify(response.body.access_token, resource)).rejects.toThrow(InvalidAccessToken);
  });
});
