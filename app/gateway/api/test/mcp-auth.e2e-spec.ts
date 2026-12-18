import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { UserAdmin } from '../src/cli/user-admin.js';
import { AccessTokenIssuer } from '../src/oauth/access-tokens.js';
import { describeDb, testConfig, resetUsers, giveUpstream, takeUpstream } from './support/test-config.js';
import { readyUser } from './support/ready-user.js';

const issuer = 'https://gw.example.com';

describeDb('/mcp/<name> access', () => {
  let app: INestApplication;
  let db: DataSource;
  let admin: UserAdmin;
  let aliceId: number;

  function token(upstream: string): Promise<string> {
    return app.get(AccessTokenIssuer).issue({ userId: aliceId, clientId: 'https://chatgpt.com/c', resource: `${issuer}/mcp/${upstream}`, scope: undefined });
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

  it('lets a valid token with a grant past the guard', async () => {
    const response = await request(app.getHttpServer()).post('/mcp/b2b').set('Authorization', `Bearer ${await token('b2b')}`);
    expect(response.status).toBe(403);
    expect(response.body.error).toBe('missing_credential');
  });

  it('rejects a token for /mcp/a on /mcp/b', async () => {
    await giveUpstream(db, 'alice@example.com', 'ponude');
    const response = await request(app.getHttpServer()).post('/mcp/ponude').set('Authorization', `Bearer ${await token('b2b')}`);
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toContain('error="invalid_token"');
    expect(response.body).toEqual({ error: 'invalid_token' });
  });

  it('returns 403 without a grant', async () => {
    const t = await token('b2b');
    await takeUpstream(db, 'b2b');
    const response = await request(app.getHttpServer()).get('/mcp/b2b').set('Authorization', `Bearer ${t}`);
    expect(response.status).toBe(403);
    expect(response.body.error).toBe('forbidden');
  });

  it('returns 401 for a disabled user or revoked tokens', async () => {
    const t = await token('b2b');
    await admin.disable('alice@example.com');
    expect((await request(app.getHttpServer()).delete('/mcp/b2b').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });

  it('returns 401 after tokens:revoke-all', async () => {
    const t = await token('b2b');
    await admin.revokeAllTokens('alice@example.com');
    expect((await request(app.getHttpServer()).post('/mcp/b2b').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });
});
