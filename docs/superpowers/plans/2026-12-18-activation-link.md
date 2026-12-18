# Activation Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins hand out a one time activation link instead of seeing a user's password and TOTP secret.

**Architecture:** A user row with `password_hash` NULL or `totp_secret` NULL is "awaiting activation". One table `user_activations` holds at most one link per user (hash of the token, expiry, pending TOTP secret). The admin app and the gateway CLI create links; the gateway serves `/activate/<token>`, which asks for exactly what the user row is missing (password, TOTP or both).

**Tech Stack:** Symfony + Doctrine DBAL + Doctrine Migrations (`app/ui`), NestJS + TypeORM `DataSource.query` + Jest (`app/gateway/api`), `qrcode` npm (already a dependency), MariaDB.

**Spec:** `docs/superpowers/specs/2026-12-18-activation-link-design.md`

## Global Constraints

- Token: 32 random bytes, base64url. Stored only as lowercase hex SHA256 in `user_activations.token_hash`.
- Link: `<public url>/activate/<token>`, public url is `gateway.public_url` (PHP) and `config.env.issuer` (Node).
- Lifetime: 72 hours. One use. A new link for a user replaces the old one.
- Password minimum: 8 characters (`MIN_PASSWORD_LENGTH`, `PasswordChangeService::MIN_LENGTH`).
- Pending TOTP secret is sealed with the shared `SecretBox`/`secret-box` key, as `users.totp_secret` is.
- The admin app never renders a password or a TOTP secret or URI of another user.
- Schema changes live in `app/ui/migrations`.
- No dashes as punctuation in any text written; no comments unless needed (Human's CLAUDE.md).

## Review Focus

- Link opened twice, or the form posted twice: second attempt shows "link no longer valid", user row unchanged.
- Reload of the activation page before submit: the same QR is shown (pending secret reused, not regenerated).
- Wrong TOTP code on submit: password not saved either; page shown again with the error and the same QR.
- Login attempt for a user awaiting activation: refused like a wrong password, with no crash on NULL `password_hash` in both the gateway and the admin app.
- Admin issues a new link while an old one is open: old token stops working.

---

### Task 1: Schema

**Files:**
- Create: `app/ui/migrations/Version20261218000000.php`
- Test: `app/ui/tests/Controller/UserTest.php` (schema is exercised by later tasks; this task verifies by running the migration)

- [ ] **Step 1:** Write the migration. `up`:
  - `ALTER TABLE users MODIFY password_hash varchar(255) NULL`
  - `CREATE TABLE user_activations (user_id int unsigned NOT NULL PRIMARY KEY, token_hash char(64) NOT NULL, pending_totp varbinary(255) NULL, expires_at datetime(3) NOT NULL, created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE KEY user_activations_token_uq (token_hash), CONSTRAINT user_activations_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE)` with the baseline's table options.
  - `down`: drop the table, `UPDATE users SET password_hash = '' WHERE password_hash IS NULL`, make the column NOT NULL again.
- [ ] **Step 2:** Run `bin/console doctrine:migrations:migrate -n` in `app/ui` against devdb and the test database. Expected: success; `SHOW CREATE TABLE user_activations` matches.
- [ ] **Step 3:** Update `.project_docs/database.md` with the column change and the new table.
- [ ] **Step 4:** Commit.

### Task 2: Gateway activation links and login guard

**Files:**
- Create: `app/gateway/api/src/auth/activation-links.ts`
- Create: `app/gateway/api/src/auth/activation-links.spec.ts`
- Modify: `app/gateway/api/src/auth/login-service.ts` (`UserRow.password_hash: string | null`, `authenticate`)
- Modify: `app/gateway/api/src/auth/login-service.spec.ts`

**Interfaces:**
- Produces:
  - `ACTIVATION_TTL_MS = 72 * 3600 * 1000`
  - `class ActivationLinks { constructor(db: DataSource, options: { encryptionKey: Buffer; issuer: string; now?: () => number }) }`
  - `issue(userId: number): Promise<string>` returns the full URL; `REPLACE INTO user_activations` with a fresh hash, `pending_totp` NULL.
  - `open(token: string): Promise<Activation | undefined>` where `Activation = { userId: number; username: string; needsPassword: boolean; needsTotp: boolean; totpSecret: Buffer | undefined }`. Undefined when unknown or expired. When `needsTotp` and `pending_totp` is NULL, generates a secret, stores it sealed, returns it; otherwise returns the stored one.
  - `complete(token: string, input: { password: string; confirm: string; code: string }): Promise<{ ok: true; username: string } | { ok: false; error: string }>`. Validates (length, match, TOTP via `verifyTotp`), then in one transaction updates `users` (`password_hash` hashed if needed, `totp_secret` = pending if needed, `must_change_password = 0`, `failed_logins = 0`, `locked_until = NULL`) and deletes the row. Unknown or expired token: `{ ok: false, error: 'This link is no longer valid. Ask your administrator for a new one.' }`.

- [ ] **Step 1: Failing tests** in `activation-links.spec.ts` (against the test database, like `login-service.spec.ts`):
  - `issue returns <issuer>/activate/<43 char base64url> and stores only the sha256`
  - `issue twice: first token opens as undefined, second opens`
  - `open after 72 h returns undefined` (inject `now`)
  - `open twice returns the same totpSecret`
  - `user with password but NULL totp: needsPassword false, needsTotp true`
  - `complete with wrong code: ok false, users row unchanged, token still opens`
  - `complete with short password: error mentions 8 characters`
  - `complete success: login-service authenticates with new password and current code; token then opens as undefined`
- [ ] **Step 2:** `pnpm test -- activation-links` → FAIL (module missing).
- [ ] **Step 3:** Implement `activation-links.ts` as specified.
- [ ] **Step 4:** Add test `authenticate refuses a user with NULL password_hash and counts no failure` to `login-service.spec.ts`; make `authenticate` treat NULL hash like an unknown user (dummy verify, `{ ok: false }`).
- [ ] **Step 5:** `pnpm test -- activation-links login-service` → PASS; `pnpm typecheck && pnpm lint` clean.
- [ ] **Step 6:** Commit.

### Task 3: Gateway activation page

**Files:**
- Create: `app/gateway/api/src/login/activation.controller.ts`
- Create: `app/gateway/api/src/login/activation-page.ts`
- Modify: `app/gateway/api/src/login/login.provider.ts` (provide `ActivationLinks`)
- Modify: `app/gateway/api/src/app.module.ts` (register `ActivationController`)
- Test: `app/gateway/api/test/activation.e2e-spec.ts`

**Interfaces:**
- Consumes: `ActivationLinks.open`, `ActivationLinks.complete`, `layout`, `passwordInput`, `hidden`, `formError`, `messagePage` from `login-page.ts`, `LoginCsrf`, `CSRF_COOKIE`, `readCookie`.
- Produces: `GET /activate/:token`, `POST /activate/:token`.
- `activationForm(options: { token: string; csrf: string; username: string; minLength: number; needsPassword: boolean; qrDataUri?: string; secret?: string; error?: string }): string`

- [ ] **Step 1: Failing e2e tests:**
  - `GET unknown token: 404 page "This link is no longer valid"`
  - `GET valid token: 200, shows username, password fields, an <img src="data:image/svg+xml...">, the base32 secret, Cache-Control no-store, Referrer-Policy no-referrer`
  - `GET for a TOTP only reset: no password fields`
  - `POST without csrf: 403`
  - `POST wrong code: 400, same QR as before`
  - `POST success: 200 "Your account is ready" with a link to /login; second POST: 404`
- [ ] **Step 2:** `pnpm test:e2e -- activation` → FAIL.
- [ ] **Step 3:** Implement. CSRF cookie set with `Path=/activate`, same flags as login. QR via `QRCode.toString(uri, { type: 'svg' })` as a data URI; CSP gains `img-src data:`. Secret shown in groups of 4 for manual entry. Page copy: "Set up your account", "Scan this code with an authenticator app, then enter the 6 digit code it shows."
- [ ] **Step 4:** `pnpm test:e2e -- activation` → PASS; `pnpm typecheck && pnpm lint` clean.
- [ ] **Step 5:** Commit.

### Task 4: Gateway CLI prints links

**Files:**
- Modify: `app/gateway/api/src/cli/user-admin.ts` (`createUser(email): Promise<{ username: string; link: string }>`, `resetPassword(username): Promise<string>` and `resetTotp(username): Promise<string>` return links)
- Modify: `app/gateway/api/src/cli/commands.ts`, `commands.spec.ts`

- [ ] **Step 1:** Update `commands.spec.ts`: create, reset password and reset totp print `Activation link (valid 72 hours): <url>` and no password, QR or `otpauth://`. The `--password` option of create is removed.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement: insert user with NULL hash and NULL totp; resets set the column NULL, revoke tokens (`revokeTokensWhere`) and call `ActivationLinks.issue`. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 5: Admin app uses links

**Files:**
- Create: `app/ui/src/Service/ActivationLinks.php` (`issue(int $userId): string`, same hashing, `REPLACE INTO`, 72 h)
- Modify: `app/ui/src/Service/UserService.php` (`create(string $email, bool $admin = false): array{error, id, link}`, `resetPassword(array $user): string`, `resetTotp(array $user): string`, new `newLink(array $user): string`; drop `UserCredentials`, QR and `terminalQr` if unused)
- Modify: `app/ui/src/Repository/UserRepository.php` (insert without secrets; `clearPassword`, `clearTotp`; `all()` adds `pending` = hash or totp NULL and `link_expired` = no row or `expires_at <= NOW(3)`)
- Modify: `app/ui/src/Controller/UserController.php` (create without password; reset routes render link; `POST /users/{id}/link`)
- Create: `app/ui/templates/users/link.html.twig`; Delete: `app/ui/templates/users/credentials.html.twig`
- Modify: `app/ui/templates/users/index.html.twig` (remove password field; badge "Awaiting activation" or "Link expired"; "New link" button for pending users)
- Modify: `app/ui/src/Security/AdminAuthenticator.php` (NULL hash fails like a wrong password)
- Modify: `app/ui/src/Command/CreateAdminCommand.php` only if it uses removed `UserService` methods; it keeps printing secrets in the terminal of the admin who runs it.
- Test: `app/ui/tests/Controller/UserTest.php`, `LoginTest.php`

- [ ] **Step 1: Failing tests:**
  - `create shows a link matching #/activate/[A-Za-z0-9_-]{43}$# and no otpauth or password`
  - `created user row has NULL password_hash and NULL totp_secret and one user_activations row`
  - `reset password nulls the hash, revokes tokens, shows a link`
  - `reset totp nulls the secret, shows a link`
  - `list shows Awaiting activation; after expires_at is moved to the past it shows Link expired and New link`
  - `New link replaces the token_hash`
  - `admin login for an admin awaiting activation is refused without an error 500`
- [ ] **Step 2:** `bin/phpunit` → FAIL. **Step 3:** Implement. Link page: "Send this link to <email>. It works once and expires in 72 hours." with Copy button. **Step 4:** `bin/phpunit` and the project's PHPStan/lint → PASS. **Step 5:** Commit.

### Task 6: Docs and PM

- [ ] Update `.project_docs/` pages for users, login and the CLI from the real code; `ugrep -c -P '[\x{2013}\x{2014}]'` on each changed doc returns 0.
- [ ] Rewrite and upload the matching PM project documents (user management, login flow, new "Activation" flow doc plus a line in `overview.md`).
- [ ] Manual check with `scripts/app-manager.sh start`: create a user in the admin app, open the link in a private window, finish setup, sign in on `/login`.
- [ ] Commit.
