# Database

MariaDB through TypeORM 1.1.3 with the `mysql2` driver. Schema changes only by migrations; `synchronize` is off.

## Code

- `app/gateway/api/src/database/database-env.ts`: `loadDatabaseEnv()` parses the DSN in `DATABASE_URL` (`mysql://user:password@host:port/database`, as in Symfony), URL decodes user and password, validates scheme and port, and reads another variable when named (tests pass `DATABASE_TEST_URL`).
- `app/gateway/api/src/database/data-source.ts`: `migrations` list, `dataSourceOptions()`, `createDataSource()` (charset `utf8mb4_unicode_ci`, timezone `Z`).
- `app/gateway/api/src/database/database.module.ts`: `DatabaseModule.forRoot(env)` wraps `TypeOrmModule.forRoot` with `autoLoadEntities`. Imported by `AppModule.forRoot`. Code uses raw SQL through the injected TypeORM `DataSource`; no entities.
- `app/gateway/api/src/database/migrations-runner.ts`: `runMigrations()` (transaction per migration, returns executed names), `revertAllMigrations()`.
- `app/gateway/api/src/database/run-migrations.ts`: entry point for `pnpm migration:run`.

## Tables (migration `1765000000000-initial-schema.ts`)

All InnoDB, `utf8mb4_unicode_ci`, timestamps `datetime(3)`.

- `users`: id, username (unique, an email address), password_hash, totp_secret (varbinary, encrypted), failed_logins, locked_until, disabled, created_at.
- `user_upstreams`: PK (user_id, upstream_name), created_at. Explicit grant per upstream.
- `user_credentials`: PK (user_id, upstream_name), credential (varbinary, encrypted), key_version, updated_at.
- `auth_codes`: code_hash (PK), user_id, client_id, redirect_uri, code_challenge, resource, scope, expires_at, used_at, created_at.
- `refresh_tokens`: token_hash (PK), family_id, user_id, client_id, resource, scope, expires_at, rotated_at, revoked_at, created_at. Indexed by family, user, expiry.
- `audit_log`: id, user_id (nullable, SET NULL on user delete), upstream, tool, started_at, duration_ms, status.

All `user_id` foreign keys cascade on delete except `audit_log`.

## Migration `1765100000000-password-change-required.ts`

Adds `users.must_change_password` (tinyint, default 1). New users and `user:reset-password` get 1; the login page clears it after a password change.

## Migration `1765200000000-token-generation.ts`

Adds `users.token_generation` (int unsigned, default 0). Access JWTs carry it as `gen`; `tokens:revoke-all` and `user:disable` increment it, which invalidates every issued access token of the user.

## Migration `1765300000000-upstreams-table.ts`

Moves the upstream list into the database. Deletes all rows of `user_upstreams` and `user_credentials` first.

- `upstreams`: name (PK, varchar 64), type (enum `mcp`, `rest`, default `mcp`), url, auth_type (enum `bearer`, `basic`, `api_key`), auth_header (nullable), auth_mode (enum `shared`, `per_user`), secret (varbinary, sealed shared secret, nullable), rest_config (json, nullable), created_at, updated_at (updated on every change). Rules: [configuration.md](configuration.md).
- `users.is_admin` (tinyint, default 0): every active user signs in to the admin app; only admins get the Users section (`/users`) ([modules/admin-ui.md](modules/admin-ui.md)).
- Foreign keys `user_upstreams.upstream_name` and `user_credentials.upstream_name` reference `upstreams.name` with ON DELETE CASCADE, so deleting an upstream drops its grants and stored credentials. Both tables and `auth_mode` were removed by `Version20261218100000` below.

## Admin app migration `Version20261218000000`

- `users.password_hash` becomes nullable. NULL `password_hash` or NULL `totp_secret` means the user is awaiting activation and cannot sign in.
- `user_activations`: user_id (PK, FK to `users`, cascade), token_hash (char 64, unique), pending_totp (varbinary, nullable, sealed), expires_at, created_at. See [modules/activation.md](modules/activation.md).

## Admin app migration `Version20261218100000`

Every MCP server has an owner.

- `upstreams.owner_id` (int unsigned, NOT NULL, FK to `users`, ON DELETE CASCADE, indexed). Existing rows go to the admin with the lowest id, or the user with the lowest id when there is no admin; with no users at all they are deleted.
- `upstreams.auth_mode` is dropped: the credential is always the upstream's own `secret`, entered by the owner, NULL until entered.
- `user_upstreams` and `user_credentials` are dropped. Access to `/mcp/<name>` is decided by `owner_id`.
- `down()` restores the column and both tables and grants every upstream to its owner.

## Admin app migration `Version20261218200000`

- `connection_log`: id, upstream (varchar 64), user_id (nullable, FK to `users`, SET NULL on delete), created_at (datetime 3), method, rpc (nullable), tool (nullable, varchar 128; the `tools/call` tool name, comma joined for a batch, `?` for an invalid name), http_status (nullable; NULL means no response was sent), interrupted, result (nullable), error (nullable, varchar 255), protocol (nullable), ip, request_headers (nullable JSON object; `authorization`, `cookie`, `proxy-authorization` stored as `[redacted]`), request_body (nullable mediumtext, raw body cut at 64 KB with `\n[truncated]` appended), duration_ms. Indexes `(upstream, created_at)` and `(created_at)`. Written by the gateway, one row per `/mcp/<name>` and `/.well-known/oauth-protected-resource/mcp/<name>` request; read by the admin Logs page; rows older than 30 days are removed by the admin app console command `app:logs:prune`.

## Writers

The gateway API and the admin app in `app/ui/` share the database. Schema changes are Doctrine migrations in `app/ui/migrations`. The gateway writes `audit_log` and `connection_log`. The admin app writes `upstreams`, `users`, and revokes tokens in `refresh_tokens`, `auth_codes`, `users.token_generation`.

## Local databases

On the shared devdb (`127.0.0.1:3306`): `mcp_gateway` (dev) and `mcp_gateway_test` (all e2e tests that boot `AppModule`, plus migration and CLI tests), both owned by user `mcp_gateway`.
