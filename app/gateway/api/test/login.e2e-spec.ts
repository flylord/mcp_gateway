import { createHash } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { verifyPassword } from '../src/auth/password.js';
import { base32Decode, totpCode } from '../src/auth/totp.js';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { GATEWAY_CONFIG } from '../src/config/gateway-config.token.js';
import type { GatewayConfig } from '../src/config/load-config.js';
import { CLIENT_METADATA_FETCHER } from '../src/oauth/client-metadata.provider.js';
import { describeDb, testConfig, resetUsers, giveUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'http://localhost:3010';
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
const NEW_PASSWORD = 'a new long passphrase';

function field(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!match) throw new Error(`no ${name} field in page`);
  return match[1]!;
}

describeDb('login page', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: UserAdmin;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(await testConfig(issuer, ['b2b']))] })
      .overrideProvider(CLIENT_METADATA_FETCHER)
      .useValue(
        async (): Promise<Response> =>
          new Response(JSON.stringify({ client_id: clientId, client_name: 'ChatGPT', redirect_uris: [redirectUri] }), {
            headers: { 'content-type': 'application/json' },
          }),
      )
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    const config = app.get<GatewayConfig>(GATEWAY_CONFIG);
    admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer });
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

  async function createUser(username: string, options: { owns?: boolean; changed?: boolean } = {}) {
    const created = await readyUser(admin, username);
    if (options.owns !== false) await giveUpstream(db, username, 'b2b');
    if (options.changed !== false) await db.query('UPDATE users SET must_change_password = 0 WHERE username = ?', [username]);
    const secret = base32Decode(new URL(created.totpUri).searchParams.get('secret')!);
    return { password: created.password, totp: () => totpCode(secret, Date.now()) };
  }

  async function openLogin() {
    const agent = request.agent(app.getHttpServer());
    const authorize = await agent.get('/authorize').query(query);
    const login = new URL(authorize.headers.location!);
    const page = await agent.get(`${login.pathname}${login.search}`);
    expect(page.status).toBe(200);
    return { agent, page, requestId: field(page.text, 'request'), csrf: field(page.text, 'csrf') };
  }

  async function user(username: string) {
    const rows = await db.query('SELECT * FROM users WHERE username = ?', [username]);
    return rows[0];
  }

  it('renders a form with CSRF token, client name and protective headers', async () => {
    const { page } = await openLogin();
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['x-frame-options']).toBe('DENY');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(String(page.headers['set-cookie'])).toMatch(/gw_login=[^;]+;.*HttpOnly/);
    expect(page.text).toContain('ChatGPT');
    expect(page.text).toContain('name="totp"');
  });

  it('shows an error page for an unknown request', async () => {
    const page = await request(app.getHttpServer()).get('/login').query({ request: 'nope' });
    expect(page.status).toBe(400);
    expect(page.text).toContain('expired');
  });

  it('refuses a sign in without an authorization request', async () => {
    const page = await request(app.getHttpServer()).get('/login');
    expect(page.status).toBe(400);
    expect(page.text).toContain('expired');
    const alice = await createUser('alice@example.com');
    const { agent, csrf } = await openLogin();
    const response = await agent.post('/login').type('form').send({ request: '', csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    expect(response.status).toBe(400);
    expect(response.headers['set-cookie'] ?? []).not.toEqual(expect.arrayContaining([expect.stringContaining('session')]));
  });

  it('logs in with password and TOTP and redirects to the client with a code', async () => {
    const alice = await createUser('alice@example.com');
    const { agent, requestId, csrf } = await openLogin();
    const response = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    expect(response.status).toBe(302);
    const location = new URL(response.headers.location!);
    expect(`${location.origin}${location.pathname}`).toBe(redirectUri);
    expect(location.searchParams.get('code')).toBeTruthy();
    expect(location.searchParams.get('state')).toBe('xyz');
    expect(location.searchParams.get('iss')).toBe(issuer);
  });

  it('redirects with access_denied when the user does not own the upstream', async () => {
    const bob = await createUser('bob@example.com', { owns: false });
    const { agent, requestId, csrf } = await openLogin();
    const response = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'bob@example.com', password: bob.password, totp: bob.totp() });
    expect(response.status).toBe(302);
    expect(new URL(response.headers.location!).searchParams.get('error')).toBe('access_denied');
  });

  it('rejects a post without a valid CSRF token or cookie', async () => {
    const alice = await createUser('alice@example.com');
    const { agent, requestId } = await openLogin();
    const body = { request: requestId, username: 'alice@example.com', password: alice.password, totp: alice.totp() };
    expect((await agent.post('/login').type('form').send({ ...body, csrf: 'forged' })).status).toBe(403);
    const { csrf } = await openLogin();
    expect((await request(app.getHttpServer()).post('/login').type('form').send({ ...body, csrf })).status).toBe(403);
  });

  it('rejects a wrong TOTP code and counts the failure', async () => {
    const alice = await createUser('alice@example.com');
    const { agent, requestId, csrf } = await openLogin();
    const response = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: '000000' === alice.totp() ? '111111' : '000000' });
    expect(response.status).toBe(401);
    expect(response.text).toContain('Invalid username, password or code');
    expect(field(response.text, 'request')).toBe(requestId);
    expect((await user('alice@example.com')).failed_logins).toBe(1);
  });

  it('locks the account after 5 failures, even for the right password', async () => {
    const alice = await createUser('alice@example.com');
    const { agent, requestId, csrf } = await openLogin();
    for (let i = 0; i < 5; i++) {
      const response = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: 'wrong', totp: alice.totp() });
      expect(response.status).toBe(401);
    }
    const row = await user('alice@example.com');
    expect(row.failed_logins).toBe(5);
    expect(row.locked_until).not.toBeNull();
    const locked = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    expect(locked.status).toBe(401);
    await admin.unlock('alice@example.com');
    const ok = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    expect(ok.status).toBe(302);
    expect((await user('alice@example.com')).failed_logins).toBe(0);
  });

  it('refuses a disabled user and an unknown user with the same message', async () => {
    const alice = await createUser('alice@example.com');
    await admin.disable('alice@example.com');
    const { agent, requestId, csrf } = await openLogin();
    const disabled = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    const unknown = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'nobody', password: 'x', totp: '123456' });
    expect(disabled.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(disabled.text).toContain('Invalid username, password or code');
    expect(unknown.text).toContain('Invalid username, password or code');
  });

  it('requires a temporary password to be changed on first login', async () => {
    const carol = await createUser('carol@example.com', { changed: false });
    const { agent, requestId, csrf } = await openLogin();
    const first = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'carol@example.com', password: carol.password, totp: carol.totp() });
    expect(first.status).toBe(200);
    expect(first.text).toContain('name="new_password"');
    const ticket = field(first.text, 'ticket');
    const pageCsrf = field(first.text, 'csrf');

    const short = await agent.post('/login/password').type('form').send({ ticket, csrf: pageCsrf, new_password: 'short', confirm_password: 'short' });
    expect(short.status).toBe(400);
    const mismatch = await agent.post('/login/password').type('form').send({ ticket, csrf: pageCsrf, new_password: NEW_PASSWORD, confirm_password: 'other long passphrase' });
    expect(mismatch.status).toBe(400);
    const same = await agent.post('/login/password').type('form').send({ ticket, csrf: pageCsrf, new_password: carol.password, confirm_password: carol.password });
    expect(same.status).toBe(400);

    const done = await agent.post('/login/password').type('form').send({ ticket, csrf: pageCsrf, new_password: NEW_PASSWORD, confirm_password: NEW_PASSWORD });
    expect(done.status).toBe(302);
    expect(new URL(done.headers.location!).searchParams.get('code')).toBeTruthy();
    const row = await user('carol@example.com');
    expect(row.must_change_password).toBe(0);
    expect(await verifyPassword(row.password_hash, NEW_PASSWORD)).toBe(true);

    const reused = await agent.post('/login/password').type('form').send({ ticket, csrf: pageCsrf, new_password: NEW_PASSWORD, confirm_password: NEW_PASSWORD });
    expect(reused.status).toBe(400);
  });

  it('refuses the old password after an admin reset', async () => {
    const alice = await createUser('alice@example.com');
    await admin.resetPassword('alice@example.com');
    expect((await user('alice@example.com')).password_hash).toBeNull();
    const { agent, requestId, csrf } = await openLogin();
    const res = await agent.post('/login').type('form').send({ request: requestId, csrf, username: 'alice@example.com', password: alice.password, totp: alice.totp() });
    expect(res.status).toBe(401);
  });
});
