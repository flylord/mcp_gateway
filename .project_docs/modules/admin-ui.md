# Admin app (`app/ui/`)

## Responsibility
Separate Symfony web app where admins manage upstreams (MCP servers and REST APIs), users and their access. It shares the gateway's MariaDB database and `GATEWAY_ENCRYPTION_KEY`; it has no migrations of its own, the gateway owns the schema ([../database.md](../database.md)). The gateway reads every change on the next request, no restart.

## Stack
Symfony 8.2 with Twig, Doctrine DBAL 4.6 (raw SQL, no ORM), Tailwind CSS standalone binary (`bin/tailwind`, `assets/app.css` to `public/build/app.css`), PHP 8.4. Versions: [../tech-stack.md](../tech-stack.md).

## Key files
- `app/ui/src/Command/PruneLogsCommand.php`: console command `app:logs:prune`, deletes `connection_log` rows older than 30 days (`ConnectionLogService::KEEP_DAYS`, compared with `UTC_TIMESTAMP(3)`) and prints how many. Run it daily from cron: `15 3 * * * cd <app dir>/app/ui && php8.4 bin/console app:logs:prune`.
- `app/ui/src/Controller/`: `SecurityController` (login, logout, password), `UpstreamController`, `UserController`, `HomeController` (`/` redirects to `/login`).
- `app/ui/src/Command/CreateAdminCommand.php`: console command `app:admin:create <email> [--password=...]`, asks for the password twice (hidden) unless `--password` is given, creates an admin through `UserService::createWithSecrets()` with that password and no forced change, and prints the TOTP URI with a terminal QR code (`UserService::terminalQr()`).
- `app/ui/src/Security/`: `AdminAuthenticator`, `AdminUser`, `AdminUserProvider`, `LoginEntryPoint`, `MustChangePasswordSubscriber`, `PasswordHasher`.
- `app/ui/src/Service/`: `UpstreamService`, `ConnectionLogService`, `UserService`, `PasswordChangeService`, `TokenRevoker`, `UserCredentials` (console only), `ActivationLinks`.
- `app/ui/src/Repository/`: `UpstreamRepository`, `UserRepository`, `TokenRepository`, `ConnectionLogRepository`.
- `app/ui/src/Upstream/UpstreamInput.php`: form validation for an upstream row, `rest_config` accepted as YAML or JSON and stored as JSON.
- `app/ui/src/Crypto/`: `SecretBox` (AES-256-GCM, same layout as the gateway), `Totp`.
- `app/ui/src/Infrastructure/`: `ConnectionFactory`, `GatewayKey`.
- `app/ui/config/packages/security.yaml`: `/login` and `/` public, `/users` and everything under it needs `ROLE_ADMIN`, everything else `ROLE_USER`. `AdminUser::getRoles()` gives every user `ROLE_USER` and adds `ROLE_ADMIN` when `is_admin = 1`. The menu shows Users only to admins. `AdminUserProvider` reloads the user on every request and `isEqualTo` compares id and admin flag, so a disabled, promoted or demoted user is signed out.

## Layout
- `base.html.twig`: dark graphite top bar (MCP servers, Users) with the active section highlighted, the signed in user and Sign out; on narrow screens it folds into a Menu. Content is centred, at most 1600 px wide.
- Look: muted light theme, no pure white, so long sessions do not glare. Tokens in the `@theme` block of `assets/app.css` (`page` #d9d9de, `surface` #e8e8ed, `stripe`, `head`, `line`, `ink` #1d1d1f, `accent` #0a5fc8). Shared classes are `@utility` rules there: `card`, `btn-primary`, `btn-secondary`, `btn-danger`, `btn-sm`, `input`, `label`, `hint`, `error`, `badge-*`, `data-table`, `code-chip`.
- Every button darkens with a 15% black overlay on hover and 25% when pressed, and shows a 3 px accent focus ring. `data-table` has a sticky darker header, odd rows in `stripe`, even rows in `surface`, and a blue tinted row hover. Row actions are small buttons, each in its own colour: New link teal, Reset password amber, Reset TOTP violet, Unlock and Enable green, Disable red. The dynamic `btn-*` names are listed in `@source inline(...)` so Tailwind builds them. Modals use the native Popover API (`popover`, `popovertarget`) styled by the `modal` utility, with a dimmed `::backdrop`.

## Routes
- `GET|POST /login`: username, password and TOTP. Password fields here and on `/password` use `templates/security/_password_input.html.twig`, with an eye button that shows or hides the value (script in `base.html.twig`). Every user that is activated and not disabled or locked gets in, admin or not. Every failure counts in `failed_logins`; after 5 (`UserRepository::MAX_FAILED_LOGINS`) the account is locked for `LOGIN_LOCK_MINUTES`. Success redirects to `/upstreams`, or to `/password` when `must_change_password` is set.
- `GET /logout`.
- `GET|POST /password`: forced password change; `MustChangePasswordSubscriber` redirects every other page to it while `must_change_password` is set.
- `GET /upstreams`: the signed in user's own upstreams (`UpstreamRepository::ownedBy()`), with the ChatGPT connector URL `{GATEWAY_PUBLIC_URL}/mcp/{name}` and a No credential badge when `secret` is NULL.
- `GET|POST /upstreams/new`, `GET|POST /upstreams/{name}/edit`, `POST /upstreams/{name}/delete`: create, edit, delete an upstream. New rows get `owner_id` of the signed in user. Delete also removes the upstream's `connection_log` rows, so a later server with the same name starts with an empty log. Edit and delete load the row with `findOwned(name, user id)`, so another user's upstream is 404, admins included. Names are globally unique: a name another user already owns gives "An MCP server with this name already exists."
- `GET /upstreams/{name}/logs`: Logs button on the MCP servers list, next to Edit. Shows `connection_log` rows of an upstream the user owns (another user's is 404, same check as Edit), newest first, 50 per page (`ConnectionLogService::PAGE_SIZE`, page clamped to 1..`MAX_PAGE` 10000) with Newer and Older links (`?page=`). `?problems=1` (Problems only) keeps rows with a result, no response, status 400 or above, or an interrupted stream. Columns: time, method, RPC (with the tool name under `tools/call`), status badge, result, error, user, IP, duration, and a View button. View opens a native Popover API modal (`log-<n>`) with the summary, the request headers as a table and the body pretty printed when it is JSON (`ConnectionLogService::details()`).
- `GET /users`: list. Status shows Disabled, Locked, Awaiting activation (password or TOTP not set and a valid link exists), Link expired (not set and no valid link) or Active. Pending users get a New link button. Add user opens a popover modal on the same page with Email, Role (radio buttons User or Admin, default User). The MCP servers column lists the servers each user owns.
- `POST /users/new`: creates the user with no password and no TOTP (`role=admin` sets `is_admin = 1`, anything else a plain user) and shows the activation link once (`templates/users/link.html.twig`, Copy button). The admin sends it by email; the user sets password and TOTP on the gateway ([activation.md](activation.md)). On an error the list is rendered again with status 422 and the modal reopened with the message and the typed email.
- `POST /users/{id}/reset-password` clears the password, `/reset-totp` clears the TOTP secret; both revoke tokens and show a new activation link. `POST /users/{id}/link` shows a new link and invalidates the old one. `/unlock`, `/disable`, `/enable`.
- The admin login refuses a user with NULL `password_hash` like a wrong password, without counting a failure.

## Rules
- Every upstream belongs to one user (`upstreams.owner_id`); only the owner sees, edits, deletes and uses it through the gateway. There are no grants and no per user credentials.
- The credential is sealed with `GATEWAY_ENCRYPTION_KEY` into `upstreams.secret`; an empty field on edit keeps the stored secret unless `auth_type` changed or none is stored. For `basic` the form takes user and password and stores `user:password`.
- Delete removes the row. Tokens are not revoked: the gateway refuses a deleted upstream anyway.
- Token revocation (`TokenRevoker`, `TokenRepository::revokeUsers()`): in one transaction sets `revoked_at` on active refresh tokens, deletes unused auth codes and increments `users.token_generation`, which kills issued access tokens. Triggered by reset password, reset TOTP and disable.
- An admin cannot disable their own account. Admin rights are given when the user is created, by the Role field or by `app:admin:create`; an existing user's role cannot be changed.
- Admins are created by the console command `app:admin:create <email>` (`app/ui/src/Command/CreateAdminCommand.php`), run in Docker: `docker compose -f Dockers/docker-compose.yml exec symfony bin/console app:admin:create <email>`. Usernames are email addresses (`UserService::USERNAME_PATTERN`, at most 64 characters), trimmed and lowercased, both here and on the Users page. The admin types the password (at least 8 characters, `PasswordChangeService::MIN_LENGTH`) or passes `--password`; `must_change_password` is 0. It prints the TOTP URI and the QR code drawn in the terminal. Errors: mismatched passwords, a short password, a bad or taken username, exit code 1.

## Configuration
`app/ui/.env` and `app/ui/.env.local`, both gitignored. Variables: `APP_ENV`, `APP_SECRET`, `APP_SHARE_DIR`, `DEFAULT_URI`, `DATABASE_URL`, `GATEWAY_ENCRYPTION_KEY` (same value as `app/gateway/api/.env`), `GATEWAY_PUBLIC_URL` (gateway public origin, for connector URLs), `LOGIN_LOCK_MINUTES`.

## Run locally
- `scripts/app-manager.sh start ui`: starts the `symfony` service of `Dockers/docker-compose.yml` (generated by `docker-tool`: `php:8.4-apache` with pdo_mysql, intl, gd, zip and Xdebug; `app/ui/` mounted at `/var/www/html`, vhost on `public/` with `AllowOverride All` and no rewrite rules of its own; routing to `index.php` comes from `app/ui/public/.htaccess`, the same file the production server uses; networks `internal` and `sharednet`, database host `devdb`), installs Composer packages when `vendor/` is missing, builds Tailwind and starts its watcher. Port `WEB_PORT` from `Dockers/.env`, 11520. PHP commands run with `docker compose -f Dockers/docker-compose.yml exec symfony <command>`. The `db` and `phpmyadmin` services are in the `standalone` profile and do not start by default.
- Run the gateway migrations first.
- `scripts/deploy.py` deploys the admin before the gateway, so the gateway migrations run after the new admin code is live.

## Checks and tests
- PHPStan level 8 on `src` and `tests` with `phpstan-symfony` (`app/ui/phpstan.dist.neon`).
- Rector, PHP 8.4 set plus dead code, code quality and type declaration sets (`app/ui/rector.php`).
- Deptrac layers (`app/ui/deptrac.yaml`): Controller uses Service and Security; Service uses Repository, Security, Upstream, Crypto, Infrastructure; Security uses Repository, Crypto, Infrastructure; Repository and Infrastructure use DBAL; Upstream and Crypto depend on nothing.
- PHPUnit (`vendor/bin/phpunit`), database from `app/ui/.env.test.local` pointing at `mcp_gateway_test`. Tests: `app/ui/tests/Controller/` (Login, Upstream, User, Access, Home), `app/ui/tests/Upstream/UpstreamInputTest.php`, `app/ui/tests/Crypto/InteropTest.php` (opens secret boxes, verifies password hashes and TOTP codes made the gateway way), helper `app/ui/tests/Support/Db.php`.
