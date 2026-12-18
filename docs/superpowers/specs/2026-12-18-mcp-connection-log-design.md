# MCP connection log in the database

## Intent
Human needs to debug why a connection between the gateway and an MCP server fails, without reading pm2 output. Every request the gateway handles for `/mcp/<name>` is stored in the database and shown on a Logs page per MCP server in the admin app.

## Goals
- Every `/mcp/<name>` request and every `/.well-known/oauth-protected-resource/mcp/<name>` request is a row in a new `connection_log` table.
- A Logs button next to Edit on the MCP servers list opens `/upstreams/<name>/logs`.
- A failed upstream call stores a short reason (for example `ECONNREFUSED`, `certificate has expired`).

## Non-goals
- OAuth lines (authorize, login, token, root discovery) stay in pm2 only; they belong to no single MCP server.
- `audit_log` is unchanged and not shown.

## Anti-goals
- Never store request or response bodies, arguments, headers, query strings or tokens.
- A logging failure never delays or breaks a request.

## Approaches
- A (picked): new `connection_log` table written by the existing connection middleware. Keeps `audit_log` meaning one row per tool call.
- B: extend `audit_log` to every request. Rejected: mixes two purposes.
- C: Logs page merging both tables. Rejected: more work, tool calls already appear as connection rows.

## Design
- Migration in `app/ui/migrations`: `connection_log` with `id`, `upstream` varchar(64), `user_id` nullable (FK to users, set null on delete), `created_at` datetime(3), `method`, `rpc` nullable, `http_status` nullable smallint (null means no response), `interrupted` bool, `result` nullable, `error` nullable varchar(255), `protocol` nullable, `ip`, `duration_ms`. Index on `(upstream, created_at)` and on `created_at`.
- `connection-log.ts` keeps its pm2 line unchanged. On close, for the two route kinds above, it hands the same fields to a `ConnectionLogStore` that inserts in the background and logs a failed insert, never throws. The GET "started" line is not stored; the close row covers it.
- `McpProxy.forward` returns the error reason for `unreachable` and `timeout`; the controller puts it in `res.locals.connectionError`, cut to 255 characters and stripped of the upstream URL's credentials.
- Admin app: `UpstreamController` gets `/upstreams/{name}/logs`, with the same ownership check as Edit. Newest first, 50 per page, a "Problems only" filter (result set or status 400 and above). Columns: time, method, RPC, status, result, error, user, IP, duration.
- Cleanup: admin app console command `app:logs:prune` deletes rows older than 30 days; Human adds it to cron.

## Left to the builder
- Exact Tailwind layout of the Logs page, following `upstreams/index.html.twig`.
- Whether the middleware gets the store through Nest DI or a factory in `main.ts`.
