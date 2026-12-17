import { loadDatabaseEnv } from '../src/database/database-env.js';
import { createDataSource } from '../src/database/data-source.js';
import { revertAllMigrations, runMigrations } from '../src/database/migrations-runner.js';

const testDatabase = process.env.DATABASE_TEST_URL;
const describeDb = testDatabase ? describe : describe.skip;

const TABLES = ['audit_log', 'auth_codes', 'refresh_tokens', 'upstreams', 'user_credentials', 'user_upstreams', 'users'];

describeDb('migrations on MariaDB', () => {
  const env = testDatabase ? loadDatabaseEnv(process.env, 'DATABASE_TEST_URL') : undefined;

  async function tableNames(): Promise<string[]> {
    const dataSource = createDataSource(env!);
    await dataSource.initialize();
    try {
      const rows: { name: string }[] = await dataSource.query(
        `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? AND table_name <> 'migrations'`,
        [env!.database],
      );
      return rows.map((row) => row.name).sort();
    } finally {
      await dataSource.destroy();
    }
  }

  beforeAll(async () => {
    await revertAllMigrations(env!);
  });

  it('creates every table on an empty database', async () => {
    expect(await runMigrations(env!)).toEqual(['InitialSchema1765000000000', 'PasswordChangeRequired1765100000000', 'TokenGeneration1765200000000', 'UpstreamsTable1765300000000']);
    expect(await tableNames()).toEqual(TABLES);
  });

  it('adds users.is_admin defaulting to 0', async () => {
    const dataSource = createDataSource(env!);
    await dataSource.initialize();
    try {
      const rows: { d: string }[] = await dataSource.query(
        `SELECT column_default AS d FROM information_schema.columns WHERE table_schema = ? AND table_name = 'users' AND column_name = 'is_admin'`,
        [env!.database],
      );
      expect(rows.map((r) => String(r.d))).toEqual(['0']);
    } finally {
      await dataSource.destroy();
    }
  });

  it('deleting an upstream cascades to user_upstreams and user_credentials', async () => {
    const dataSource = createDataSource(env!);
    await dataSource.initialize();
    try {
      const user = await dataSource.query(`INSERT INTO users (username, password_hash) VALUES ('cascade', 'x')`);
      await dataSource.query(`INSERT INTO upstreams (name, type, url, auth_type, auth_mode) VALUES ('a', 'mcp', 'http://localhost/mcp', 'bearer', 'per_user')`);
      await dataSource.query('INSERT INTO user_upstreams (user_id, upstream_name) VALUES (?, ?)', [user.insertId, 'a']);
      await dataSource.query('INSERT INTO user_credentials (user_id, upstream_name, credential, key_version) VALUES (?, ?, ?, 1)', [user.insertId, 'a', Buffer.from('x')]);
      await dataSource.query(`DELETE FROM upstreams WHERE name = 'a'`);
      const [grants] = await dataSource.query('SELECT COUNT(*) AS n FROM user_upstreams');
      const [creds] = await dataSource.query('SELECT COUNT(*) AS n FROM user_credentials');
      expect([Number(grants.n), Number(creds.n)]).toEqual([0, 0]);
      await dataSource.query(`DELETE FROM users WHERE username = 'cascade'`);
    } finally {
      await dataSource.destroy();
    }
  });

  it('reports nothing pending on a second run', async () => {
    expect(await runMigrations(env!)).toEqual([]);
  });

  it('reverts every table', async () => {
    await revertAllMigrations(env!);
    expect(await tableNames()).toEqual([]);
  });
});
