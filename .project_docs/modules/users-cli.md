# Users and admin CLI

## Responsibility
Admin management of gateway users, their upstream grants and their OAuth tokens. Login and lockout counting live in [login.md](login.md). The admin app ([admin-ui.md](admin-ui.md)) offers the same user and access operations on the web, plus admin rights. Admins are created only by the admin app (`bin/console app:admin:create`); this CLI creates plain users.

## Entry points and key files
- `app/api/src/cli/main.ts`: CLI entry. Calls `loadConfig()` (needs `.env`), opens a TypeORM `DataSource`, runs one command, exits 1 with `[FAIL] <message>` on error.
- `app/api/src/cli/commands.ts`: `COMMANDS` table and `runCommand()` (argument count check, usage message).
- `app/api/src/cli/user-admin.ts`: `UserAdmin` class, raw SQL on `users`, `upstreams` (existence check), `user_upstreams`, `refresh_tokens`, `auth_codes`.
- `app/api/src/auth/password.ts`: argon2id via `@node-rs/argon2` (memory 19456 KiB, time 2, parallelism 1), `generatePassword()` (18 random bytes, base64url).
- `app/api/src/auth/totp.ts`: base32, `generateTotpSecret()` (20 bytes), `totpCode()` (RFC 6238, SHA1, 30 s, 6 digits), `totpUri()` (label and issuer are the `GATEWAY_ISSUER` host).
- `app/api/src/crypto/secret-box.ts`: `seal()`/`open()`, AES-256-GCM with `GATEWAY_ENCRYPTION_KEY`; layout iv (12) + tag (16) + ciphertext; optional AAD argument.

## Commands
Run in `app/api` as `pnpm <command>` (each builds first, then runs `dist/cli/main.js`):

- `user:create <email> [--password <password>]`: plain user, `is_admin` stays 0. The username is the email, trimmed and lowercased, at most 64 characters. Without `--password` a random password is generated. Either way the password is temporary (`must_change_password = 1`). Prints the password, the TOTP URI and a QR code for an authenticator app (package `qrcode`). Options are parsed by `runCommand()` in `app/api/src/cli/commands.ts`; an unknown option or one without a value is an error.
- `user:reset-password <username>`: new temporary password, sets `must_change_password`, clears failed logins and lock.
- `user:reset-totp <username>`: new TOTP secret, prints URI.
- `user:disable <username>`: sets `disabled`, revokes the user's tokens (refresh, codes, access). `user:enable <username>` clears it.
- `user:unlock <username>`: `failed_logins = 0`, `locked_until = NULL`.
- `user:list`: username, status (active/disabled, admin, locked), failed logins, upstreams, created time.
- `user:grant <username> <upstream>`: upstream must exist in the `upstreams` table; idempotent.
- `user:revoke <username> <upstream>`: removes the grant; reports when none existed.
- `tokens:revoke-all [username]`: sets `revoked_at` on active refresh tokens and deletes unused auth codes, and increments `users.token_generation`, for everyone or one user. Issued access tokens are rejected at once by `AccessTokenVerifier`.

## Data
TOTP secrets are stored encrypted in `users.totp_secret`. Secrets and passwords are printed only to the admin terminal, never stored in plain text.

## Tests
- `app/api/src/auth/password.spec.ts`, `src/auth/totp.spec.ts` (RFC 6238 vectors), `src/crypto/secret-box.spec.ts`, `src/cli/commands.spec.ts` (fake admin).
- `app/api/test/user-admin.e2e-spec.ts`: `UserAdmin` against MariaDB, runs only with `DATABASE_TEST_NAME`.
