# Login page

## Responsibility
Server rendered sign in for a pending `/authorize` request: username, password, TOTP code, lockout, and a forced password change on first login. On success it calls `AuthorizationService.complete()` and redirects to the client. Every authorization needs a fresh login. Without `request` (standalone) the page signs the user in to the My tokens page instead, see [tokens.md](tokens.md).

## Key files
- `app/gateway/api/src/login/login.controller.ts`: `GET /login`, `POST /login`, `POST /login/password`
- `app/gateway/api/src/login/login-page.ts`: HTML templates, `escapeHtml()`, `passwordInput()` (password field with an eye button that shows or hides the value; every password field on `/login` and `/login/password` uses it)
- `app/gateway/api/src/login/csrf.ts`: `LoginCsrf`, `readCookie()`, cookie `gw_login`
- `app/gateway/api/src/login/password-change-tickets.ts`: in memory tickets, 5 minute TTL
- `app/gateway/api/src/login/login.provider.ts`: Nest providers
- `app/gateway/api/src/auth/login-service.ts`: `LoginService.authenticate()`, `changePassword()`, `MAX_FAILED_LOGINS` (5), `MIN_PASSWORD_LENGTH` (8)
- `app/gateway/api/src/auth/totp.ts`: `verifyTotp()` accepts the current 30 s step and one either side

## Flow
1. `GET /login?request=<id>`: unknown or expired id gives 400; no or empty `request` renders the standalone form. Otherwise sets `gw_login` (random, `Path=/login; HttpOnly; SameSite=Strict; Max-Age=1800`, `Secure` when the issuer is https) unless already present, and renders the form with the client name, upstream name and a CSRF token (HMAC of the cookie value with a key derived from `GATEWAY_JWT_SIGNING_KEY`).
2. `POST /login`: bad or missing CSRF token or cookie gives 403. Username is trimmed and lowercased. Any failure (unknown user, disabled, locked, wrong password, wrong code) gives 401 with the same message `Invalid username, password or code.`. Unknown users and users awaiting activation (NULL `password_hash`) still run an argon2 verify against a dummy hash and count no failure.
3. Success with `must_change_password = 1`: 200 password change form carrying a ticket. Otherwise 302 to the client redirect from `complete()` (code, or `access_denied` without a grant).
4. `POST /login/password`: CSRF check, ticket check (400 if missing), new password at least 8 characters, matching confirmation, different from the current one (400 with message otherwise). Then clears `must_change_password`, deletes the ticket and redirects as above.
5. Standalone success (also after a password change): creates a `gw_session` cookie and redirects 302 to `/tokens`.

## Lockout
- Wrong password or code on an active, unlocked user increments `failed_logins`; reaching 5 sets `locked_until` to now plus `LOGIN_LOCK_MINUTES`. A failure after an expired lock restarts the count at 1.
- A TOTP secret that cannot be decrypted (sealed under another `GATEWAY_ENCRYPTION_KEY`) counts as a wrong code: 401 for the user, a failure counted, and one `LoginService` error line in the log naming the user id and username, the decryption error and the fix (matching key, or `user:reset-totp`).
- Success resets `failed_logins` and `locked_until`. `user:unlock` clears the lock early.

## Headers
All responses: `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-...'; frame-ancestors 'none'; base-uri 'none'`, where the hash is `PASSWORD_TOGGLE_SCRIPT_SRC` from `login-page.ts`, the only script allowed. No `form-action`, because the POST answer redirects to the client origin.

## Known limits
- No TOTP replay protection: a code stays valid for its window and can be reused within it.
- Pending requests and password change tickets are in memory and lost on restart.

## Tests
`app/gateway/api/test/login.e2e-spec.ts`; `verifyTotp` in `app/gateway/api/src/auth/totp.spec.ts`; the undecryptable TOTP secret in `app/gateway/api/src/auth/login-service.spec.ts`.
