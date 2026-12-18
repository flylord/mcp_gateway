# Testing and checks

Run from `app/gateway/`:

- `pnpm build`: `tsc -p tsconfig.build.json` in `api`
- `pnpm typecheck`: `tsc --noEmit` in every package
- `pnpm lint`: `tsc` with `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride`
- `pnpm test`: in `api`, unit specs (`src/**/*.spec.ts`, `test/jest-unit.config.js`) then e2e specs (`test/*.e2e-spec.ts`, `test/jest-e2e.config.js`)

- `pnpm --filter @mcp-gateway/api migration:run`: build and apply pending migrations
- `scripts/app-manager.sh start|stop|restart|status` (repo root): runs `start:dev` on the host on `PORT` from `app/gateway/api/.env` (default 3010), checks the devdb port first and waits for `GET /health`
- `scripts/app-manager.sh start ui`: admin app in the Docker `symfony` service on port 11520; its checks and tests: see [modules/admin-ui.md](modules/admin-ui.md)
- Admin CLI commands: see [modules/users-cli.md](modules/users-cli.md)

## Fake MCP upstream

`app/gateway/api/test/fake-mcp/fake-mcp-server.ts`: `startFakeMcpServer({ sessions, responseMode?, requiredAuthorization?, headerDelayMs?, rejectOrigin?, requiredHost? })` starts a Streamable HTTP MCP server on a random `127.0.0.1` port at `/mcp`, for integration tests that must not depend on real upstreams.

- Methods `initialize`, `tools/list`, `tools/call` (one `echo` tool); notifications get 202.
- `sessions: false`: POST only, GET and DELETE return 405. `sessions: true`: `initialize` issues `Mcp-Session-Id`, later requests without it get 400, unknown ids 404; GET opens an SSE stream fed by `notify()`, DELETE ends the session.
- `responseMode: 'sse'` answers POST as an SSE event instead of JSON; `requiredAuthorization` returns 401 on a mismatched `Authorization` header.
- `requests` records method, path, headers and body of every request so tests can check forwarded credentials; `reset()` clears it, `close()` stops the server.
- Covered by `app/gateway/api/test/fake-mcp-server.e2e-spec.ts`.

Existing tests: `app/gateway/api/src/health/health.controller.spec.ts`, `app/gateway/api/src/database/database-env.spec.ts`, `app/gateway/api/src/config/*.spec.ts` (including `upstreams.spec.ts` and `upstream-store.spec.ts`), `app/gateway/api/test/health.e2e-spec.ts`, `app/gateway/api/src/oauth/discovery.spec.ts`, `app/gateway/api/src/oauth/client-metadata.spec.ts`, `app/gateway/api/src/oauth/authorize.spec.ts`, `app/gateway/api/test/authorize.e2e-spec.ts`, `app/gateway/api/test/client-metadata.e2e-spec.ts`, `app/gateway/api/test/oauth-discovery.e2e-spec.ts`, `app/gateway/api/src/auth/*.spec.ts`, `app/gateway/api/src/crypto/secret-box.spec.ts`, `app/gateway/api/src/errors/describe-error.spec.ts`, `app/gateway/api/src/crypto/credential-box.spec.ts`, `app/gateway/api/src/cli/commands.spec.ts`, `app/gateway/api/test/login.e2e-spec.ts`, `app/gateway/api/src/oauth/jwt.spec.ts`, `app/gateway/api/test/token.e2e-spec.ts`, `app/gateway/api/src/mcp/mcp-access.spec.ts`, `app/gateway/api/test/mcp-auth.e2e-spec.ts`, `app/gateway/api/src/mcp/proxy-headers.spec.ts`, `app/gateway/api/test/mcp-proxy.e2e-spec.ts`, `app/gateway/api/test/mcp-upstream-quirks.e2e-spec.ts`, `app/gateway/api/test/mcp-credentials.e2e-spec.ts`, `app/gateway/api/src/mcp/tool-calls.spec.ts`, `app/gateway/api/src/mcp/rate-limiter.spec.ts`, `app/gateway/api/test/mcp-rate-limit.e2e-spec.ts`, `app/gateway/api/src/mcp/audit-log.spec.ts`, `app/gateway/api/test/mcp-audit.e2e-spec.ts`, `app/gateway/api/test/tokens.e2e-spec.ts`, `app/gateway/api/src/mcp/missing-credential.spec.ts`, `app/gateway/api/src/tokens/upstream-check.spec.ts`, `app/gateway/api/test/user-admin.e2e-spec.ts`, `app/gateway/api/test/activation-links.e2e-spec.ts`, `app/gateway/api/test/activation.e2e-spec.ts`, `app/gateway/api/test/migrations.e2e-spec.ts`, `app/gateway/api/src/rest/rest-tools.spec.ts`, `app/gateway/api/src/rest/rest-call.spec.ts`, `app/gateway/api/src/rest/openapi-tools.spec.ts`, `app/gateway/api/src/rest/yaml-tools.spec.ts`, `app/gateway/api/test/mcp-rest.e2e-spec.ts`, `app/gateway/api/test/mcp-rest-yaml.e2e-spec.ts`.

Every e2e spec that boots `AppModule` (health, discovery, client metadata, authorize, login, token, mcp auth, mcp proxy, mcp upstream quirks, mcp credentials, mcp rate limit, mcp audit, mcp rest, mcp rest yaml) plus the CLI and migration specs is skipped unless `DATABASE_TEST_URL` is set, and needs the devdb running. `app/gateway/api/test/support/test-config.ts`: `testConfig(issuer, upstreams, urls?)` runs migrations on the test database, replaces the `upstreams` table with the given names or `UpstreamSeed` rows (`secret` is sealed) and returns a `GatewayConfig` with random keys; `describeDb` skips without the test database.
