import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { base32Decode, totpCode } from '../src/auth/totp.js';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import type { GatewayConfig } from '../src/config/load-config.js';
import { openCredential } from '../src/crypto/credential-box.js';
import { type FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';
import { describeDb, testConfig } from './support/test-config.js';

const issuer = 'http://localhost:3010';
const NEW_PASSWORD = 'a new long passphrase';

function field(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!match) throw new Error(`no ${name} field in page`);
  return match[1]!;
}

describeDb('my tokens page', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: UserAdmin;
  let config: GatewayConfig;
  let upstream: FakeMcpServer;

  beforeAll(async () => {
    upstream = await startFakeMcpServer({ sessions: true, requiredAuthorization: 'Bearer secret-one' });
    config = await testConfig(issuer, ['b2b', 'djia', 'ponude', 'shared', 'keyed'], { b2b: upstream.url });
    config.upstreams = config.upstreams.map((u) => {
      if (u.name === 'djia') return { ...u, auth: { type: 'basic', mode: 'per_user' } };
      if (u.name === 'keyed') return { ...u, auth: { type: 'api_key', header: 'X-Api-Key', mode: 'per_user' } };
      if (u.name === 'shared') return { ...u, auth: { type: 'bearer', mode: 'shared', secretEnv: 'SHARED_SECRET' } };
      return u;
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    admin = new UserAdmin(db, { encryptionKey: config.env.encryptionKey, issuer, upstreams: ['b2b', 'djia', 'ponude', 'shared', 'keyed'] });
  });

  beforeEach(async () => {
    await db.query('DELETE FROM users');
  });

  afterAll(async () => {
    await db?.query('DELETE FROM users');
    await app?.close();
    await upstream?.close();
  });

  async function createUser(username: string, changed = true) {
    const created = await admin.createUser(username);
    for (const name of ['b2b', 'djia', 'shared', 'keyed']) await admin.grant(username, name);
    if (changed) await db.query('UPDATE users SET must_change_password = 0 WHERE username = ?', [username]);
    const secret = base32Decode(new URL(created.totpUri).searchParams.get('secret')!);
    return { password: created.password, totp: () => totpCode(secret, Date.now()) };
  }

  async function signIn(username: string) {
    const user = await createUser(username);
    const agent = request.agent(app.getHttpServer());
    const page = await agent.get('/login');
    expect(page.status).toBe(200);
    const response = await agent.post('/login').type('form').send({ request: '', csrf: field(page.text, 'csrf'), username, password: user.password, totp: user.totp() });
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/tokens');
    expect(String(response.headers['set-cookie'])).toMatch(/gw_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax/);
    const tokens = await agent.get('/tokens');
    expect(tokens.status).toBe(200);
    return { agent, tokens, csrf: field(tokens.text, 'csrf') };
  }

  async function stored(username: string) {
    return db.query('SELECT c.user_id, c.upstream_name, c.credential, c.key_version FROM user_credentials c JOIN users u ON u.id = c.user_id WHERE u.username = ? ORDER BY c.upstream_name', [username]);
  }

  it('redirects to the login page without a session', async () => {
    const response = await request(app.getHttpServer()).get('/tokens');
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/login');
  });

  it('lists only granted per user upstreams, with two fields for basic', async () => {
    const { tokens } = await signIn('alice');
    expect(tokens.headers['cache-control']).toBe('no-store');
    expect(tokens.headers['x-frame-options']).toBe('DENY');
    expect(tokens.text).toContain('b2b');
    expect(tokens.text).toContain('djia');
    expect(tokens.text).not.toContain('ponude');
    expect(tokens.text).not.toContain('shared');
    expect(tokens.text).toContain('name="token"');
    expect(tokens.text).toContain('name="basic_user"');
    expect(tokens.text).toContain('name="basic_password"');
    expect(tokens.text).toContain('Not set');
  });

  it('saves, replaces and deletes a token, storing only ciphertext and never showing it', async () => {
    const { agent, csrf } = await signIn('alice');
    const saved = await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: 'secret-one' });
    expect(saved.status).toBe(303);
    expect(saved.headers.location).toBe('/tokens');
    let rows = await stored('alice');
    expect(rows).toHaveLength(1);
    expect(rows[0].credential.includes(Buffer.from('secret-one'))).toBe(false);
    expect(openCredential(config.env.encryptionKey, rows[0].user_id, rows[0].upstream_name, rows[0])).toBe('secret-one');
    expect(rows[0].key_version).toBe(1);

    const page = await agent.get('/tokens');
    expect(page.text).not.toContain('secret-one');
    expect(page.text).toContain('Saved');

    await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: 'secret-two' });
    rows = await stored('alice');
    expect(openCredential(config.env.encryptionKey, rows[0].user_id, rows[0].upstream_name, rows[0])).toBe('secret-two');

    expect((await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'delete' })).status).toBe(303);
    expect(await stored('alice')).toHaveLength(0);
  });

  it('offers an API key field for an api_key upstream and saves the key', async () => {
    const { agent, tokens, csrf } = await signIn('alice');
    expect(tokens.text).toContain('API key<input name="token"');
    expect((await agent.post('/tokens/keyed').type('form').send({ csrf, action: 'save', token: 'key-one' })).status).toBe(303);
    const rows = await stored('alice');
    expect(openCredential(config.env.encryptionKey, rows[0].user_id, rows[0].upstream_name, rows[0])).toBe('key-one');
  });

  it('checks a saved token with one initialize to the upstream', async () => {
    const { agent, csrf } = await signIn('alice');
    expect((await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'check' })).status).toBe(400);
    await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: 'secret-one' });
    expect((await agent.get('/tokens')).text).toContain('value="check"');
    upstream.reset();
    const good = await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'check' });
    expect(good.status).toBe(200);
    expect(good.text).toContain('b2b: The token works.');
    expect(upstream.requests[0]!.headers.authorization).toBe('Bearer secret-one');
    expect(upstream.requests[0]!.body).toMatchObject({ method: 'initialize' });
    await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: 'wrong' });
    const bad = await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'check' });
    expect(bad.text).toContain('b2b: The server rejected the token.');
    expect(bad.text).not.toContain('wrong');
  });

  it('stores basic credentials as user:password and rejects a colon in the user', async () => {
    const { agent, csrf } = await signIn('alice');
    const bad = await agent.post('/tokens/djia').type('form').send({ csrf, action: 'save', basic_user: 'a:b', basic_password: 'pw' });
    expect(bad.status).toBe(400);
    const ok = await agent.post('/tokens/djia').type('form').send({ csrf, action: 'save', basic_user: 'wpuser', basic_password: 'app pass word' });
    expect(ok.status).toBe(303);
    const rows = await stored('alice');
    expect(openCredential(config.env.encryptionKey, rows[0].user_id, rows[0].upstream_name, rows[0])).toBe('wpuser:app pass word');
  });

  it('rejects an empty token, a forged CSRF token, and upstreams not offered to the user', async () => {
    const { agent, csrf } = await signIn('alice');
    expect((await agent.post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: '  ' })).status).toBe(400);
    expect((await agent.post('/tokens/b2b').type('form').send({ csrf: 'forged', action: 'save', token: 'x' })).status).toBe(403);
    expect((await agent.post('/tokens/ponude').type('form').send({ csrf, action: 'save', token: 'x' })).status).toBe(404);
    expect((await agent.post('/tokens/shared').type('form').send({ csrf, action: 'save', token: 'x' })).status).toBe(404);
    expect((await request(app.getHttpServer()).post('/tokens/b2b').type('form').send({ csrf, action: 'save', token: 'x' })).status).toBe(302);
    expect(await stored('alice')).toHaveLength(0);
  });

  it('ends the session on sign out and for a disabled user', async () => {
    const { agent, csrf } = await signIn('alice');
    expect((await agent.post('/tokens/logout').type('form').send({ csrf })).status).toBe(303);
    expect((await agent.get('/tokens')).status).toBe(302);

    const bob = await signIn('bob');
    await admin.disable('bob');
    expect((await bob.agent.get('/tokens')).status).toBe(302);
  });

  it('lands on the tokens page after a forced password change on a standalone login', async () => {
    const carol = await createUser('carol', false);
    const agent = request.agent(app.getHttpServer());
    const page = await agent.get('/login');
    const csrf = field(page.text, 'csrf');
    const first = await agent.post('/login').type('form').send({ request: '', csrf, username: 'carol', password: carol.password, totp: carol.totp() });
    expect(first.status).toBe(200);
    const done = await agent
      .post('/login/password')
      .type('form')
      .send({ ticket: field(first.text, 'ticket'), csrf: field(first.text, 'csrf'), new_password: NEW_PASSWORD, confirm_password: NEW_PASSWORD });
    expect(done.status).toBe(302);
    expect(done.headers.location).toBe('/tokens');
    expect((await agent.get('/tokens')).status).toBe(200);
  });
});
