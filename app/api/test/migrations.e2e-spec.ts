import { loadDatabaseEnv } from '../src/database/database-env.js';
import { createDataSource } from '../src/database/data-source.js';
import { revertAllMigrations, runMigrations } from '../src/database/migrations-runner.js';

const testDatabase = process.env.DATABASE_TEST_NAME;
const describeDb = testDatabase ? describe : describe.skip;

const TABLES = ['audit_log', 'auth_codes', 'refresh_tokens', 'user_credentials', 'user_upstreams', 'users'];

describeDb('migrations on MariaDB', () => {
  const env = testDatabase ? loadDatabaseEnv(process.env, testDatabase) : undefined;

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
    expect(await runMigrations(env!)).toEqual(['InitialSchema1765000000000', 'PasswordChangeRequired1765100000000', 'TokenGeneration1765200000000']);
    expect(await tableNames()).toEqual(TABLES);
  });

  it('reports nothing pending on a second run', async () => {
    expect(await runMigrations(env!)).toEqual([]);
  });

  it('reverts every table', async () => {
    await revertAllMigrations(env!);
    expect(await tableNames()).toEqual([]);
  });
});
