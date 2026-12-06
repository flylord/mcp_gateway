# Architecture

- One process: `app/api/src/main.ts` first validates configuration with `loadConfig()` (exits with code 1 on errors, see [configuration.md](configuration.md)), then boots the NestJS app with `AppModule.forRoot(config)` on the validated `PORT` (default 3010).
- `app/api/src/app.module.ts`: `AppModule.forRoot(config)` imports `DatabaseModule.forRoot(config.env.database)`, registers `HealthController`, `AuthorizeController`, `DiscoveryController`, `McpChallengeController`, `LoginController`, `TokenController` and provides the `GatewayConfig` under the `GATEWAY_CONFIG` token (`app/api/src/config/gateway-config.token.ts`), plus `ClientMetadataResolver` (see [modules/oauth-cimd.md](modules/oauth-cimd.md)) the authorize providers (see [modules/oauth-authorize.md](modules/oauth-authorize.md)) and the login providers (see [modules/login.md](modules/login.md)) and the token providers (see [modules/oauth-token.md](modules/oauth-token.md)).
- OAuth discovery and the `/mcp/<name>` 401 challenge: see [modules/oauth-discovery.md](modules/oauth-discovery.md).
- `GET /health` returns `{ "status": "ok" }` (`app/api/src/health/health.controller.ts`), typed with `HealthStatus` from `@mcp-gateway/shared`.
- No global route prefix. `AccessTokenVerifier` exists but no route uses it yet: every `/mcp/<name>` request gets 401.
- Database layer (TypeORM, MariaDB) is imported by `AppModule`; the app needs a reachable database at boot. See [database.md](database.md).
