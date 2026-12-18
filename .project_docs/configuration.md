# Configuration

Environment validated at startup by `loadConfig()` in `app/gateway/api/src/config/load-config.ts`, called from `app/gateway/api/src/main.ts` before Nest starts. On any problem it throws `ConfigError`, which lists every problem; `main.ts` prints the message and exits with code 1.

## Environment (`app/gateway/api/.env`)

`app/gateway/api/.env` is gitignored, template in `app/gateway/api/.env.example`. Loaded by `start:dev` and `migration:run` via `node --env-file-if-exists=.env`, and by Jest via `app/gateway/api/test/setup/load-env.ts`. Parsed by `loadGatewayEnv()` in `app/gateway/api/src/config/gateway-env.ts`.

- `PORT`: HTTP port, default 3010, integer 1 to 65535.
- `DATABASE_URL`: required, a Symfony style DSN `mysql://user:password@host:port/database` (scheme `mysql` or `mariadb`, port defaults to 3306, special characters in the password URL encoded), via `loadDatabaseEnv()`.
- `DATABASE_TEST_URL`: optional DSN of the test database; when set, the database e2e specs run against it.
- `GATEWAY_ISSUER`: required public origin. Must be https without path, query or fragment; http is accepted only for `localhost`, `127.0.0.1`, `[::1]`. Stored as the URL origin.
- `GATEWAY_ENCRYPTION_KEY`: required, base64 of exactly 32 bytes (seals upstream secrets and TOTP secrets; the admin app needs the same value).
- `GATEWAY_JWT_SIGNING_KEY`: required, base64 of at least 32 bytes.
- `LOGIN_LOCK_MINUTES`: optional, default 15, integer of at least 1; how long an account stays locked after 5 failed logins.
- `PROXY_BODY_LIMIT`: optional, default `10mb`, size like `512kb` or `10mb`; JSON body limit for POST requests, applied by `configureApp()` in `app/gateway/api/src/app-setup.ts` (called from `main.ts` and e2e tests).
- `UPSTREAM_TIMEOUT_MS`: optional, default `30000`, positive integer; time allowed for an upstream to connect and send response headers before the proxy answers 504. Streamed bodies have no timeout.

Upstream secrets are not env variables: they live sealed in `upstreams.secret` (see below).

## Upstreams (table `upstreams`)

Managed in the admin app ([modules/admin-ui.md](modules/admin-ui.md)); no file. `UpstreamStore` (`app/gateway/api/src/config/upstream-store.ts`) reads the table on every request (`list()`, `get(name)`), so changes apply without a restart. Each row goes through `parseUpstreamRow()` in `app/gateway/api/src/config/upstreams.ts`; an invalid row is logged as a warning and skipped. Rules:

- `name`: matches `^[a-z0-9][a-z0-9_-]{0,63}$` (primary key, unique across all users).
- `owner_id`: the user who owns the upstream; only that user may use it through the gateway and manage it in the admin app.
- `type`: `mcp` (proxied) or `rest` (gateway serves MCP itself, see [modules/rest-mcp.md](modules/rest-mcp.md)).
- `url`: http or https URL; for `rest` the base URL of the REST API.
- `auth_type`: `bearer`, `basic` or `api_key`.
- `auth_header`: required for `api_key` and only allowed there; a valid header name other than `Accept`, `Content-Type`, `Content-Length`, `Host`, `Cookie`, `Mcp-Session-Id`, `Mcp-Protocol-Version`.
- `secret`: the owner's credential sealed with `GATEWAY_ENCRYPTION_KEY` (AES-256-GCM), NULL until entered; for `basic` the plain value is `user:password`. Read by `DbUpstreamAuthorization` in `app/gateway/api/src/mcp/upstream-authorization.ts`.
- `rest_config`: JSON, only with `type: rest`, validated by `parseRestConfig()`:
  - `openapi`: `spec` (http(s) URL or an inline spec mapping; no file paths), `operations` (non empty list of allowed operationIds), `descriptions` (optional map from a listed operationId to a tool description). See [modules/rest-mcp.md](modules/rest-mcp.md).
  - `tools`: hand written tools for an API without a spec; see [modules/rest-mcp.md](modules/rest-mcp.md). The admin app accepts this block as YAML or JSON and stores JSON.

Known upstreams; each upstream's own token or WordPress user decides the allowed tools:

- `b2b`: bearer, `<b2b host>/api/mcp`; b2b answers only on its portal host (`B2B_HOST`), so the URL must use that host name, not a bare `localhost` port.
- `ponude`: bearer, `/api/mcp`, stateless, GET and DELETE answer 405.
- `project_manager`: bearer, `/mcp`, sessions with `Mcp-Session-Id` (UUID) on POST, GET and DELETE; rejects a foreign `Origin`.
- `djia-builder`: basic (WordPress user and application password), `/wp-json/djia-builder/v1/mcp`, POST only, rejects a foreign `Origin`, off until enabled in the plugin settings.

The proxy never forwards `Origin` (`requestHeaders()` in `app/gateway/api/src/mcp/proxy-headers.ts`).

Result type `Upstream` carries no secret; it has `updatedAt` from the row.

The loaded `GatewayConfig` is injected into Nest through the `GATEWAY_CONFIG` provider of `AppModule.forRoot(config)`.

## Production layout

- `scripts/deploy.py` deploys the gateway (`app/gateway/`) to `REMOTE_GATEWAY_PATH` (mcp-gateway.mybench.net) and the admin (`app/ui/`) to `REMOTE_UI_PATH` (mcp-admin.mybench.net). The admin domain's document root is `public_html/public`. Order: the admin first (Tailwind build, sync, `composer.phar install` with `composer.phar` downloaded on the first deploy and kept by the sync, `cache:clear`, all run with `REMOTE_PHP` from the deploy env file, default `/usr/bin/php8.4`), then the gateway (`pnpm build`, sync, migrations, pm2 reload).
- Both apps read a `.env.prod` in their own folder, placed on the server by hand. Deploy never uploads, copies or links any `.env*` file. pm2 loads the gateway's via `node_args` in `app/gateway/ecosystem.config.cjs`. The admin's `public/index.php` and `bin/console` set the Symfony Runtime `dotenv_path` to `.env.prod` when that file exists, so the admin needs no `.env` on the server. The file must set `APP_ENV=prod`, `APP_SECRET`, `DEFAULT_URI` (the admin's public origin; `composer install` runs `cache:clear`, which fails without it), `DATABASE_URL` (read by both apps), plus the `GATEWAY_*` keys and `LOGIN_LOCK_MINUTES`.
- Admin app logging (`app/ui/config/packages/monolog.yaml`): Monolog `rotating_file` handlers write daily files to `app/ui/var/log/` and keep 30. Dev logs everything to `dev-YYYY-MM-DD.log`. Prod writes JSON to `prod-YYYY-MM-DD.log` only when a request hits an error (fingers crossed, 404 and 405 excluded), and deprecations to `prod.deprecations-YYYY-MM-DD.log`. Every sign in attempt goes, in every environment, to its own `login` channel and `<env>.login-YYYY-MM-DD.log` (also daily, 30 kept): success at info, each failure at warning with its reason (expired CSRF, unknown user, awaiting activation, disabled, locked, wrong password, wrong TOTP code), errors such as an undecryptable TOTP secret at error. Each line has username, user id, IP and user agent, never the password or code. Written by `AdminAuthenticator`.
