import { loadDatabaseEnv } from './database-env.js';
import { runMigrations } from './migrations-runner.js';

try {
  const names = await runMigrations(loadDatabaseEnv());
  console.log(`[OK] Migrations executed: ${names.length > 0 ? names.join(', ') : 'none pending'}`);
} catch (error) {
  console.error('[FAIL] Migration run failed:', error);
  process.exit(1);
}
