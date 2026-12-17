import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

let migrated: Promise<unknown> | undefined;

/** Brings the test database to the schema of the admin app's Doctrine migrations, once per worker. */
export function migrateTestDatabase(): Promise<unknown> {
  migrated ??= promisify(execFile)(resolve(process.cwd(), '../../../scripts/app-manager.sh'), ['migrate', 'test']);
  return migrated;
}
