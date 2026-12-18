import type { DataSource } from 'typeorm';
import { generatePassword, hashPassword } from '../../src/auth/password.js';
import { generateTotpSecret, totpUri } from '../../src/auth/totp.js';
import type { UserAdmin, UserAdminOptions } from '../../src/cli/user-admin.js';
import { seal } from '../../src/crypto/secret-box.js';

/** A user who already finished activation; without a chosen password the generated one is temporary. */
export async function readyUser(admin: UserAdmin, email: string, chosenPassword?: string): Promise<{ username: string; password: string; totpUri: string }> {
  const { db, options } = admin as unknown as { db: DataSource; options: UserAdminOptions };
  const username = email.trim().toLowerCase();
  const password = chosenPassword ?? generatePassword();
  const secret = generateTotpSecret();
  await db.query('INSERT INTO users (username, password_hash, must_change_password, totp_secret) VALUES (?, ?, ?, ?)', [
    username,
    await hashPassword(password),
    chosenPassword === undefined ? 1 : 0,
    seal(options.encryptionKey, secret),
  ]);
  return { username, password, totpUri: totpUri(secret, username, options.issuer) };
}
