# Database

MariaDB through TypeORM 1.1.3 with the `mysql2` driver. Schema changes only by migrations; `synchronize` is off.

## Code

- `app/api/src/database/database-env.ts`: `loadDatabaseEnv()` reads `DATABASE_*`, names every missing variable, validates the port, accepts a database name override (used by tests).
- `app/api/src/database/data-source.ts`: `migrations` list, `dataSourceOptions()`, `createDataSource()` (charset `utf8mb4_unicode_ci`, timezone `Z`).
- `app/api/src/database/database.module.ts`: `DatabaseModule.forRoot(env)` wraps `TypeOrmModule.forRoot` with `autoLoadEntities`. Not imported by `AppModule` yet.
- `app/api/src/database/migrations-runner.ts`: `runMigrations()` (transaction per migration, returns executed names), `revertAllMigrations()`.
- `app/api/src/database/run-migrations.ts`: entry point for `pnpm migration:run`.

## Tables (migration `1765000000000-initial-schema.ts`)

All InnoDB, `utf8mb4_unicode_ci`, timestamps `datetime(3)`.

- `users`: id, username (unique), password_hash, totp_secret (varbinary, encrypted), failed_logins, locked_until, disabled, created_at.
- `user_upstreams`: PK (user_id, upstream_name), created_at. Explicit grant per upstream.
- `user_credentials`: PK (user_id, upstream_name), credential (varbinary, encrypted), key_version, updated_at.
- `auth_codes`: code_hash (PK), user_id, client_id, redirect_uri, code_challenge, resource, scope, expires_at, used_at, created_at.
- `refresh_tokens`: token_hash (PK), family_id, user_id, client_id, resource, scope, expires_at, rotated_at, revoked_at, created_at. Indexed by family, user, expiry.
- `audit_log`: id, user_id (nullable, SET NULL on user delete), upstream, tool, started_at, duration_ms, status.

All `user_id` foreign keys cascade on delete except `audit_log`.

## Local databases

On the shared devdb (`127.0.0.1:3306`): `mcp_gateway` (dev) and `mcp_gateway_test` (migration e2e test), both owned by user `mcp_gateway`.
