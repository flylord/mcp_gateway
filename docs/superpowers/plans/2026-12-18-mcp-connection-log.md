# MCP connection log in the database: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store every `/mcp/<name>` connection line in MariaDB and show it on a Logs page per MCP server.

**Architecture:** The existing Express middleware `connection-log.ts` also hands its fields to a `ConnectionLogStore` that inserts into `connection_log` without awaiting. The proxy returns an error reason that the controller passes on through `res.locals.connectionError`. The Symfony admin app reads the table on `/upstreams/{name}/logs`.

**Tech Stack:** NestJS + TypeORM raw queries, Jest; Symfony + Doctrine DBAL, PHPUnit, Twig + Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-18-mcp-connection-log-design.md`

## Global Constraints
- Never store bodies, arguments, headers, query strings or tokens.
- An insert failure is logged with Nest `Logger`, never thrown, never awaited by the request.
- `error` at most 255 characters, no URL userinfo.
- Retention 30 days, via `pnpm cli logs:prune`.
- Schema changes live in `app/ui/migrations` only.
- No dashes as punctuation in any text written.

## Review Focus
- Upstream name with uppercase in the path: middleware regex is case insensitive; store the name lowercased as `UpstreamStore` uses it.
- Request that never got a response (`no_response`): `http_status` NULL, row still written.
- Database down: requests still return 200 and one error line is logged.
- Error message containing `https://user:pass@host`: userinfo removed before storing.
- Plain user opening another owner's `/upstreams/x/logs`: 404.

---

### Task 1: Migration

**Files:** Create `app/ui/migrations/Version20261218200000.php`

- [ ] Create `connection_log`: `id bigint unsigned AI PK`, `upstream varchar(64) NOT NULL`, `user_id int unsigned NULL` (FK users ON DELETE SET NULL), `created_at datetime(3) NOT NULL`, `method varchar(8) NOT NULL`, `rpc varchar(32) NULL`, `http_status smallint unsigned NULL`, `interrupted tinyint(1) NOT NULL DEFAULT 0`, `result varchar(64) NULL`, `error varchar(255) NULL`, `protocol varchar(10) NULL`, `ip varchar(45) NOT NULL`, `duration_ms int unsigned NOT NULL`; keys `(upstream, created_at)`, `(created_at)`. `down()` drops it.
- [ ] Run `bin/console doctrine:migrations:migrate -n` in `app/ui` and for the test DB; expect success.

### Task 2: ConnectionLogStore and prune command (gateway)

**Files:** Create `app/gateway/api/src/connection-log-store.ts`, `connection-log-store.spec.ts`; modify `src/cli/commands.ts`, `src/cli/main.ts`, `src/cli/commands.spec.ts`.

**Produces:**
- `interface ConnectionEntry { upstream: string; userId: number | null; createdAt: Date; method: string; rpc: string | null; httpStatus: number | null; interrupted: boolean; result: string | null; error: string | null; protocol: string | null; ip: string; durationMs: number }`
- `class ConnectionLogStore { constructor(db: Queryable, logger?: Pick<Logger,'error'>); record(e: ConnectionEntry): Promise<void>; prune(days: number): Promise<number> }`
- CLI command `logs:prune` (no args) prints `Deleted <n> connection log rows older than 30 days`. `runCommand` takes `{ admin, logs }`.

- [ ] Tests: `record` issues one `INSERT INTO connection_log` with 12 params in column order; a rejecting db logs `Connection log insert failed: db down` and resolves; `prune(30)` runs `DELETE FROM connection_log WHERE created_at < NOW(3) - INTERVAL ? DAY` with `[30]` and returns `affectedRows`; `runCommand` for `logs:prune` prints the line above.
- [ ] Implement, run `pnpm test:unit`, expect PASS.

### Task 3: Middleware writes rows, proxy gives a reason

**Files:** Modify `src/connection-log.ts`, `src/connection-log.spec.ts`, `src/app-setup.ts`, `src/mcp/mcp-proxy.ts`, `src/mcp/mcp.controller.ts`; extend `test/mcp-audit.e2e-spec.ts` or create `test/mcp-connection-log.e2e-spec.ts`.

**Consumes:** `ConnectionLogStore`, `ConnectionEntry`.

- [ ] `connectionLog` becomes `createConnectionLog(store?: Pick<ConnectionLogStore,'record'>)` returning the middleware. pm2 line unchanged. For paths matching `^/mcp/([a-z0-9_-]{1,64})/?$` or `^/\.well-known/oauth-protected-resource/mcp/(...)` it calls `void store.record(...)` with the lowercased name, `rpc` only for MCP POST, `error` from `res.locals.connectionError`.
- [ ] `configureApp` builds the store from `app.get(DataSource)`.
- [ ] `ProxyOutcome` unreachable and timeout carry `reason: string`: the innermost `cause` message (or code, for example `ECONNREFUSED`), userinfo stripped by `new URL` rewrite or regex `//[^/@\s]+@` to `//`, cut to 255. Controller sets `res.locals.connectionError = outcome.reason`.
- [ ] Unit tests: `/mcp/pm` POST records `{upstream:'pm', rpc:'tools/list', httpStatus:200, userId:7}` and no field contains `SECRET`; `/token` records nothing; `headersSent:false` records `httpStatus:null`; existing pm2 tests still pass.
- [ ] E2E: a call to `down` produces a row with `result='upstream_unavailable'` and `error` containing `ECONNREFUSED`; a call to `up` produces a row with `http_status=200` and no `argument-secret-4711` in any column.
- [ ] Run `pnpm typecheck && pnpm lint && pnpm test`, expect PASS.

### Task 4: Logs page in the admin app

**Files:** Create `app/ui/src/Service/ConnectionLogService.php`, `app/ui/templates/upstreams/logs.html.twig`, `app/ui/tests/Controller/UpstreamLogsTest.php`; modify `UpstreamController.php`, `templates/upstreams/index.html.twig`.

- [ ] `ConnectionLogService::page(string $upstream, int $page, bool $problemsOnly): array{rows: list<array>, hasMore: bool}`; 50 per page, newest first; problems means `result IS NOT NULL OR http_status IS NULL OR http_status >= 400 OR interrupted = 1`. Joins `users` for the username.
- [ ] Route `GET /upstreams/{name}/logs` (`upstream_logs`), uses `current()` for the ownership check, query `page` and `problems=1`.
- [ ] Template: table with time, method, RPC, status, result, error, user, IP, duration; "Problems only" toggle; Newer and Older links; empty state "No requests logged yet."; Logs button before Edit on the list.
- [ ] Tests: owner sees a seeded row; foreign upstream returns 404; `problems=1` hides a 200 row and shows a `upstream_unavailable` row; page 2 shows row 51; list page has a link to `/upstreams/b2b/logs`.
- [ ] Run `vendor/bin/phpunit`, expect PASS.

### Task 5: Docs, PM, commit
- [ ] Update `.project_docs/database.md`, `modules/mcp-proxy.md`, `modules/admin-ui.md`, `architecture.md`, `modules/users-cli.md`; cron line for `logs:prune`.
- [ ] Update PM project knowledge, move task to In Review, commit once.
