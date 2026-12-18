# Users and admin CLI

## Responsibility
Admin management of gateway users and their OAuth tokens. Login and lockout counting live in [login.md](login.md). The admin app ([admin-ui.md](admin-ui.md)) offers the same user operations on the web, plus admin rights and MCP servers, which every user owns and manages there. Admins are created only by the admin app (the Role field on the Users page, or `bin/console app:admin:create`); this CLI creates plain users.

## Entry points and key files
- `app/gateway/api/src/cli/main.ts`: CLI entry. Calls `loadConfig()` (needs `.env`), opens a TypeORM `DataSource`, runs one command, exits 1 with `[FAIL] <message>` on error.
- `app/gateway/api/src/cli/commands.ts`: `COMMANDS` table and `runCommand()` (argument count check, usage message).
- `app/gateway/api/src/cli/user-admin.ts`: `UserAdmin` class, raw SQL on `users`, `upstreams` (owned names for `user:list`), `refresh_tokens`, `auth_codes`.
- `app/gateway/api/src/auth/password.ts`: argon2id via `@node-rs/argon2` (memory 19456 KiB, time 2, parallelism 1), `generatePassword()` (18 random bytes, base64url).
- `app/gateway/api/src/auth/totp.ts`: base32, `generateTotpSecret()` (20 bytes), `totpCode()` (RFC 6238, SHA1, 30 s, 6 digits), `totpUri()` (label and issuer are the `GATEWAY_ISSUER` host).
- `app/gateway/api/src/crypto/secret-box.ts`: `seal()`/`open()`, AES-256-GCM with `GATEWAY_ENCRYPTION_KEY`; layout iv (12) + tag (16) + ciphertext; optional AAD argument.

## Commands
Run in `app/gateway/api` as `pnpm <command>` (each builds first, then runs `dist/cli/main.js`):

- `user:create <email>`: plain user, `is_admin` stays 0, with no password and no TOTP. The username is the email, trimmed and lowercased, at most 64 characters. Prints an activation link valid 72 hours ([activation.md](activation.md)).
- `user:reset-password <username>`: clears the password, failed logins and lock, revokes the user's tokens and prints an activation link.
- `user:reset-totp <username>`: clears the TOTP secret, revokes the user's tokens and prints an activation link.
- `user:disable <username>`: sets `disabled`, revokes the user's tokens (refresh, codes, access). `user:enable <username>` clears it.
- `user:unlock <username>`: `failed_logins = 0`, `locked_until = NULL`.
- `user:list`: username, status (active/disabled, admin, locked), failed logins, the upstreams the user owns, created time.
- `logs:prune`: deletes `connection_log` rows older than 30 days and prints how many. Run it daily from cron, for example `15 3 * * * cd <app dir>/app/gateway/api && pnpm logs:prune`.
- `tokens:revoke-all [username]`: sets `revoked_at` on active refresh tokens and deletes unused auth codes, and increments `users.token_generation`, for everyone or one user. Issued access tokens are rejected at once by `AccessTokenVerifier`.

## Data
TOTP secrets are stored encrypted in `users.totp_secret`. The CLI never prints a password or a TOTP secret; users set both on the activation page.

## Tests
- `app/gateway/api/src/auth/password.spec.ts`, `src/auth/totp.spec.ts` (RFC 6238 vectors), `src/crypto/secret-box.spec.ts`, `src/cli/commands.spec.ts` (fake admin).
- `app/gateway/api/test/user-admin.e2e-spec.ts`: `UserAdmin` against MariaDB, runs only with `DATABASE_TEST_URL`.
- `app/gateway/api/test/support/ready-user.ts`: `readyUser(admin, email, password?)` inserts a user who finished activation, for e2e specs that need to sign in.
