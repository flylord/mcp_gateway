# Activation links

## Responsibility
Lets a user set their own password and TOTP, so no admin ever sees them. A user whose `password_hash` or `totp_secret` is NULL is awaiting activation and cannot sign in anywhere. The admin sends the link by email himself; the gateway sends no mail.

## Entry points and key files
- `app/gateway/api/src/auth/activation-links.ts`: `ActivationLinks` with `issue(userId)`, `open(token)`, `complete(token, input)`; `ACTIVATION_TTL_MS` (72 h), `LINK_INVALID`.
- `app/gateway/api/src/login/activation.controller.ts`: `GET /activate/:token`, `POST /activate/:token`.
- `app/gateway/api/src/login/activation-page.ts`: `activationForm()`, `activationDone()`.
- `app/ui/src/Service/ActivationLinks.php` and `app/ui/src/Repository/ActivationRepository.php`: `issue(int $userId)` for the admin app, `TTL_HOURS` (72).
- `app/gateway/api/src/cli/user-admin.ts`: `createUser`, `resetPassword`, `resetTotp` return a link.

## Link
- `<public url>/activate/<token>`, token is 32 random bytes in base64url. The public url is `GATEWAY_PUBLIC_URL` in the admin app and `GATEWAY_ISSUER` in the gateway.
- Table `user_activations` holds at most one row per user (`user_id` is the key): `token_hash` (sha256 hex of the token), `pending_totp` (sealed TOTP secret, set on first open), `expires_at`. Issuing a new link replaces the row, so the old link stops working.
- Expiry is computed in UTC on both sides: `UTC_TIMESTAMP(3)` in PHP, JS dates with TypeORM timezone `Z` in the gateway.
- The token is never stored, so a link is shown once. A lost or expired link is replaced with New link on the Users page.

## Flow
1. Admin creates a user (both columns NULL), resets the password (`password_hash` NULL) or resets TOTP (`totp_secret` NULL). Resets also revoke all tokens. The admin page shows the link with a Copy button.
2. `GET /activate/<token>`: unknown, replaced or expired token, a disabled user, or a user with nothing left to set gives 404 `This link is no longer valid. Ask your administrator for a new one.`. Otherwise it sets a CSRF cookie (`gw_login`, path `/activate`) and shows only what is missing: password and repeat (at least 8 characters), and/or a QR code (SVG data URI from package `qrcode`), the key in groups of 4 for manual entry and a code field. The TOTP secret is made on the first open and kept in `pending_totp` (written only while NULL, so concurrent first opens agree), so a reload shows the same QR. A new link resets `pending_totp`.
3. `POST /activate/<token>`: bad CSRF gives 403. Short or mismatched password, or a wrong code, gives 400 with the message and the same QR; nothing is saved. Success, in one transaction: deletes the row (a second submit gets 404), writes the password hash and/or the TOTP secret, sets `must_change_password = 0`, clears `failed_logins` and `locked_until`. The page says the account is ready and links to `/login`.

Pages carry `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a CSP that allows only inline styles, `data:` images and the password toggle script.

## Tests
- `app/gateway/api/test/activation-links.e2e-spec.ts`: issue, replace, expiry, stable QR secret, partial resets, wrong code, short password, success and single use.
- `app/gateway/api/test/activation.e2e-spec.ts`: the page, headers, CSRF, wrong code, success.
- `app/ui/tests/Controller/UserTest.php`: links on create and reset, Awaiting activation, Link expired, New link.
