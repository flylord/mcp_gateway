import { randomBytes } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ActivationLinks } from '../src/auth/activation-links.js';
import { base32Decode, totpCode } from '../src/auth/totp.js';
import { hashPassword } from '../src/auth/password.js';
import { AppModule } from '../src/app.module.js';
import { GATEWAY_CONFIG } from '../src/config/gateway-config.token.js';
import type { GatewayConfig } from '../src/config/load-config.js';
import { describeDb, testConfig, resetUsers } from './support/test-config.js';

const issuer = 'http://localhost:3010';
const PASSWORD = 'a long new passphrase';

function field(html: string, name: string): string {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!match) {
    throw new Error(`no ${name} field in page`);
  }
  return match[1]!;
}

function secretOf(html: string): Buffer {
  const match = /data-secret>([A-Z2-7 ]+)</.exec(html);
  if (!match) {
    throw new Error('no secret in page');
  }
  return base32Decode(match[1]!.replace(/ /g, ''));
}

describeDb('activation page', () => {
  let app: INestApplication;
  let db: DataSource;
  let links: ActivationLinks;
  let key: Buffer;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(await testConfig(issuer))] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get(DataSource);
    key = app.get<GatewayConfig>(GATEWAY_CONFIG).env.encryptionKey;
    links = new ActivationLinks(db, { encryptionKey: key, issuer });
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

  async function newLink(options: { password?: boolean } = {}): Promise<string> {
    const hash = options.password ? await hashPassword('old password') : null;
    const result = await db.query('INSERT INTO users (username, password_hash, totp_secret) VALUES (?, ?, NULL)', ['ana@example.com', hash]);
    return new URL(await links.issue(Number(result.insertId))).pathname;
  }

  async function openPage(path: string) {
    const agent = request.agent(app.getHttpServer());
    const page = await agent.get(path);
    return { agent, page };
  }

  it('GET unknown token: 404 page "This link is no longer valid"', async () => {
    const res = await request(app.getHttpServer()).get(`/activate/${randomBytes(32).toString('base64url')}`);
    expect(res.status).toBe(404);
    expect(res.text).toContain('This link is no longer valid');
  });

  it('GET valid token: shows username, password fields, QR, secret and protective headers', async () => {
    const { page } = await openPage(await newLink());
    expect(page.status).toBe(200);
    expect(page.text).toContain('ana@example.com');
    expect(page.text).toContain('name="password"');
    expect(page.text).toMatch(/<img [^>]*src="data:image\/svg\+xml/);
    expect(secretOf(page.text)).toHaveLength(20);
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['referrer-policy']).toBe('no-referrer');
    expect(page.headers['content-security-policy']).toContain('img-src data:');
  });

  it('GET for a TOTP only reset: no password fields', async () => {
    const { page } = await openPage(await newLink({ password: true }));
    expect(page.status).toBe(200);
    expect(page.text).not.toContain('name="password"');
  });

  it('POST without csrf: 403', async () => {
    const path = await newLink();
    const { agent } = await openPage(path);
    const res = await agent.post(path).type('form').send({ password: PASSWORD, confirm: PASSWORD, code: '000000' });
    expect(res.status).toBe(403);
  });

  it('POST wrong code: 400, same QR as before', async () => {
    const path = await newLink();
    const { agent, page } = await openPage(path);
    const res = await agent.post(path).type('form').send({ csrf: field(page.text, 'csrf'), password: PASSWORD, confirm: PASSWORD, code: '000000' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('authenticator code is not correct');
    expect(secretOf(res.text).equals(secretOf(page.text))).toBe(true);
  });

  it('POST success: account ready without a gateway sign in link; second POST: 404', async () => {
    const path = await newLink();
    const { agent, page } = await openPage(path);
    const form = { csrf: field(page.text, 'csrf'), password: PASSWORD, confirm: PASSWORD, code: totpCode(secretOf(page.text), Date.now()) };
    const res = await agent.post(path).type('form').send(form);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Your account is ready');
    expect(res.text).not.toContain('href="/login"');
    const again = await agent.post(path).type('form').send(form);
    expect(again.status).toBe(404);
    const rows = await db.query('SELECT password_hash, totp_secret FROM users WHERE username = ?', ['ana@example.com']);
    expect(rows[0].password_hash).not.toBeNull();
  });
});
