# Configuration

Validated at startup by `loadConfig()` in `app/api/src/config/load-config.ts`, called from `app/api/src/main.ts` before Nest starts. On any problem it throws `ConfigError`, which lists every problem; `main.ts` prints the message and exits with code 1.

## Environment (`app/api/.env`)

`app/api/.env` is gitignored, template in `app/api/.env.example`. Loaded by `start:dev` and `migration:run` via `node --env-file-if-exists=.env`, and by Jest via `app/api/test/setup/load-env.ts`. Parsed by `loadGatewayEnv()` in `app/api/src/config/gateway-env.ts`.

- `PORT`: HTTP port, default 3010, integer 1 to 65535.
- `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`: required, via `loadDatabaseEnv()`.
- `DATABASE_TEST_NAME`: optional; when set, `test/migrations.e2e-spec.ts` runs against that database.
- `GATEWAY_ISSUER`: required public origin. Must be https without path, query or fragment; http is accepted only for `localhost`, `127.0.0.1`, `[::1]`. Stored as the URL origin.
- `GATEWAY_ENCRYPTION_KEY`: required, base64 of exactly 32 bytes (for per user upstream secrets).
- `GATEWAY_JWT_SIGNING_KEY`: required, base64 of at least 32 bytes.
- `LOGIN_LOCK_MINUTES`: optional, default 15, integer of at least 1; how long an account stays locked after 5 failed logins.
- `PROXY_BODY_LIMIT`: optional, default `10mb`, size like `512kb` or `10mb`; JSON body limit for POST requests, applied by `configureApp()` in `app/api/src/app-setup.ts` (called from `main.ts` and e2e tests).
- `UPSTREAM_TIMEOUT_MS`: optional, default `30000`, positive integer; time allowed for an upstream to connect and send response headers before the proxy answers 504. Streamed bodies have no timeout.
- `UPSTREAMS_FILE`: optional path to the upstream list, default `upstreams.yaml` relative to the working directory.
- Shared upstream secrets: any variable named by an upstream's `secret_env`; read from `process.env` on every request. For `basic` the value is `user:password`.

## Upstreams (`upstreams.yaml`)

Gitignored at repo root; template `app/api/upstreams.example.yaml`. Parsed by `parseUpstreams()` in `app/api/src/config/upstreams.ts` with the `yaml` package. Rules:

- Top level key `upstreams`: non empty list.
- `name`: matches `^[a-z0-9][a-z0-9_-]{0,63}$`, unique.
- `type`: optional, `mcp` (default, proxied) or `rest` (gateway serves MCP itself, see [modules/rest-mcp.md](modules/rest-mcp.md)).
- `url`: http or https URL; for `rest` the base URL of the REST API.
- `auth.type`: `bearer`, `basic` or `api_key`.
- `auth.header`: required for `api_key` and only allowed there; a valid header name other than `Accept`, `Content-Type`, `Content-Length`, `Host`, `Cookie`, `Mcp-Session-Id`, `Mcp-Protocol-Version`.
- `auth.mode`: `shared` or `per_user`.
- `auth.secret_env`: required with `shared` (an uppercase env variable name that must be set), forbidden with `per_user`.
- `openapi`: only with `type: rest`. `spec` (file path, relative to the upstreams file directory, or http(s) URL, read once at startup), `operations` (non empty list of allowed operationIds), `descriptions` (optional map from a listed operationId to a tool description). See [modules/rest-mcp.md](modules/rest-mcp.md).
- `tools`: only with `type: rest`. Hand written tools for an API without a spec; see [modules/rest-mcp.md](modules/rest-mcp.md).

Known upstreams in the template, all `per_user` because each upstream's own token or WordPress user decides the allowed tools:

- `b2b`: bearer, `<b2b host>/api/mcp`; b2b answers only on its portal host (`B2B_HOST`), so the URL must use that host name, not a bare `localhost` port.
- `ponude`: bearer, `/api/mcp`, stateless, GET and DELETE answer 405.
- `project_manager`: bearer, `/mcp`, sessions with `Mcp-Session-Id` (UUID) on POST, GET and DELETE; rejects a foreign `Origin`.
- `djia-builder`: basic (WordPress user and application password), `/wp-json/djia-builder/v1/mcp`, POST only, rejects a foreign `Origin`, off until enabled in the plugin settings.

The proxy never forwards `Origin` (`requestHeaders()` in `app/api/src/mcp/proxy-headers.ts`).

Result type `Upstream` (`auth.secretEnv` holds the variable name, never the secret).

The loaded `GatewayConfig` is injected into Nest through the `GATEWAY_CONFIG` provider of `AppModule.forRoot(config)`.
