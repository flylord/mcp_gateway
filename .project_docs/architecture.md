# Architecture

- One process: NestJS app bootstrapped in `app/api/src/main.ts`, listening on `PORT` (default 3000).
- `app/api/src/app.module.ts` registers only `HealthController`.
- `GET /health` returns `{ "status": "ok" }` (`app/api/src/health/health.controller.ts`), typed with `HealthStatus` from `@mcp-gateway/shared`.
- No global route prefix, no auth yet.
- Database layer (TypeORM, MariaDB) exists with migrations but is not wired into `AppModule` yet. See [database.md](database.md).
