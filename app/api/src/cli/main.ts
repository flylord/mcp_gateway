import { loadConfig } from '../config/load-config.js';
import { createDataSource } from '../database/data-source.js';
import { runCommand } from './commands.js';
import { UserAdmin } from './user-admin.js';

try {
  const config = loadConfig();
  const db = createDataSource(config.env.database);
  await db.initialize();
  try {
    const admin = new UserAdmin(db, {
      encryptionKey: config.env.encryptionKey,
      issuer: config.env.issuer,
      upstreams: config.upstreams.map((u) => u.name),
    });
    await runCommand(admin, process.argv.slice(2), (line) => console.log(line));
  } finally {
    await db.destroy();
  }
} catch (error) {
  console.error(`[FAIL] ${(error as Error).message}`);
  process.exitCode = 1;
}
