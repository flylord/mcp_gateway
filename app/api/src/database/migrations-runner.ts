import type { DatabaseEnv } from './database-env.js';
import { createDataSource, migrations } from './data-source.js';

export async function runMigrations(env: DatabaseEnv): Promise<string[]> {
  const dataSource = createDataSource(env);
  await dataSource.initialize();
  try {
    const executed = await dataSource.runMigrations({ transaction: 'each' });
    return executed.map((migration) => migration.name);
  } finally {
    await dataSource.destroy();
  }
}

export async function revertAllMigrations(env: DatabaseEnv): Promise<void> {
  const dataSource = createDataSource(env);
  await dataSource.initialize();
  try {
    for (let i = 0; i < migrations.length; i++) {
      await dataSource.undoLastMigration({ transaction: 'each' });
    }
  } finally {
    await dataSource.destroy();
  }
}
