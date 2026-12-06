# Architecture

- One process: `app/api/src/main.ts` first validates configuration with `loadConfig()` (exits with code 1 on errors, see [configuration.md](configuration.md)), then boots the NestJS app on the validated `PORT` (default 3000).
- `app/api/src/app.module.ts` registers only `HealthController`.
- `GET /health` returns `{ "status": "ok" }` (`app/api/src/health/health.controller.ts`), typed with `HealthStatus` from `@mcp-gateway/shared`.
- No global route prefix, no auth yet.
- Database layer (TypeORM, MariaDB) exists with migrations but is not wired into `AppModule` yet. See [database.md](database.md).
