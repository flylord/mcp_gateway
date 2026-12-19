# MCP proxy

## Responsibility
Transparent passthrough from `/mcp/<name>` to the upstream `url` from the `upstreams` table, after `McpAuthGuard` (see [mcp-access.md](mcp-access.md)). Does not filter MCP content; it reads only the JSON RPC method and tool name of POST bodies to count tool calls. The connection log (`connection-log.ts`) stores each request's headers, credentials redacted, and its body up to 64 KB in `connection_log`; responses are never stored.

## Entry points and key files
- `app/gateway/api/src/mcp/mcp.controller.ts`: `McpController.handle`, looks up the upstream, asks `UPSTREAM_AUTHORIZATION` for the credential, calls `McpProxy.forward`
- `app/gateway/api/src/mcp/mcp-proxy.ts`: `McpProxy.forward(target, req, res)`, returns `relayed` (with status), `unreachable`, `timeout` or `credential_rejected`
- `app/gateway/api/src/mcp/proxy-headers.ts`: `requestHeaders()`, `responseHeaders()`
- `app/gateway/api/src/mcp/tool-calls.ts`: `toolCalls(rawBody)`, lists the `tools/call` messages of a single or batch body as `{ tool }` (name only, never arguments); invalid JSON gives `[]`.
- `app/gateway/api/src/mcp/rate-limiter.ts`: `ToolCallRateLimiter.take(userId, count)`, in memory sliding window per user, registered in `mcp.provider.ts` with 60 calls per 60000 ms
- `app/gateway/api/src/mcp/upstream-authorization.ts`: `UpstreamAuthorization` interface, `UPSTREAM_AUTHORIZATION` token and `DbUpstreamAuthorization` (registered in `mcp.provider.ts`)

## Behavior
1. Any method is forwarded with global `fetch` (`redirect: manual`); POST sends `req.rawBody` byte for byte. `main.ts` creates the app with `rawBody: true`; without it the proxy falls back to the unread stream or `JSON.stringify(req.body)`.
2. Request headers sent: only `Content-Type`, `Accept`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `Mcp-Method`, `Mcp-Name`, `Last-Event-ID`, plus the credential header from `UpstreamAuthorization` (`CredentialHeader` `{ name, value }`: `Authorization`, or the configured header for `api_key`). The incoming gateway token, `Origin` and cookies are never sent.
3. Response: upstream status unchanged; headers `Content-Type`, `Mcp-Session-Id`, `Mcp-Protocol-Version`; for `text/event-stream` also `Cache-Control: no-cache` and `X-Accel-Buffering: no`. Headers are flushed at once and the body is piped without buffering (JSON and SSE, including the long lived GET stream).
4. Client disconnect aborts the upstream request.
5. Connection failure before a response: 502 `{"error":"upstream_unavailable"}`, no upstream URL in the body.
6. No response headers within `UPSTREAM_TIMEOUT_MS` (default 30000): the request is aborted and the client gets 504 `{"error":"upstream_timeout"}`. The timer is cleared once headers arrive, so long lived SSE streams are never cut.
7. Upstream 401 is not relayed (it would start a new OAuth flow in ChatGPT): the body is discarded and the client gets 502 `{"error":"upstream_credential_rejected"}`, without `WWW-Authenticate`. Other upstream statuses (404, 405, ...) pass through unchanged.

## Rate limit
- After the guard and before the credential lookup, `McpController.handle` counts `toolCalls(req.rawBody)` for POST and calls `take()`. Other methods, `tools/list`, notifications and GET or DELETE count as zero.
- A batch counts every `tools/call` in it and is accepted or rejected whole; a rejected request is not counted.
- Over the limit: 429 `{"error":"rate_limited"}` with `Retry-After` in seconds, and the upstream is not called.
- State lives in process memory: one pm2 instance, reset on restart.

## Connection log
- `app/gateway/api/src/connection-log.ts`: `createConnectionLog(store)` is the Express middleware registered in `configureApp`. It prints the `[Connection]` pm2 line as before and, for `/mcp/<name>` and `/.well-known/oauth-protected-resource/mcp/<name>`, hands the same fields to `ConnectionLogStore.record()` without awaiting. The upstream name is stored lowercased. A 404 answer (unknown upstream) stores nothing.
- `app/gateway/api/src/connection-log-store.ts`: inserts one `connection_log` row; a failed insert is logged as `Connection log insert failed: <message>`, never thrown. While 100 inserts are pending (database slow or down) further rows are dropped, with one `Connection log insert skipped` line per episode. Old rows are deleted by the admin app (`app:logs:prune`, see [admin-ui.md](admin-ui.md)).
- `McpProxy.forward` returns `reason` for `unreachable` (innermost error cause message or code, from `upstreamErrorReason` in `src/mcp/upstream-error.ts`, URL credentials removed, at most 255 characters) and `timeout` (`No response headers within <ms> ms`). `McpController` puts it in `res.locals.connectionError`, stored as `error`.
- Never stored: bodies, arguments, headers, query strings, tokens.

## Audit log
- `app/gateway/api/src/mcp/audit-log.ts`: `AuditLog.record(entry, calls)` inserts one `audit_log` row per `tools/call` (user, upstream, tool, start time, duration, status); requests without tool calls write nothing. Arguments, responses and tokens are never stored.
- `McpController` calls it without awaiting, so the insert never delays or breaks the response; a failed insert is logged with Nest `Logger`, not thrown.
- Status: `ok` (relayed, upstream status below 400), `http_<status>` (relayed 4xx/5xx), `rate_limited`, `missing_credential`, `upstream_unavailable`, `upstream_timeout`, `upstream_credential_rejected`. Duration of a relayed call runs until the response stream ends. Requests rejected by `McpAuthGuard` are not logged.

## Credential injection
- The credential is always `upstreams.secret` of the upstream, entered by its owner in the admin app, opened with `open()` from `app/gateway/api/src/crypto/secret-box.ts` and `GATEWAY_ENCRYPTION_KEY`. A secret that fails to decrypt is logged as a warning and treated as missing; an empty column is missing.
- `credentialHeader()` builds the header: `bearer` sends `Authorization: Bearer <secret>`; `basic` sends `Authorization: Basic base64(<secret>)`, the secret being `user:password`; `api_key` sends the raw secret in `auth.header`.
- No secret found: `{ kind: 'missing' }`. The upstream is never called; `missingCredentialReply()` in `app/gateway/api/src/mcp/missing-credential.ts` answers locally so the connector can still be added before a credential exists. The text is `No credential is stored for the MCP server "<name>". Enter it in the admin app, then try again.`
  - POST with JSON RPC messages (single or batch), 200 `application/json`: `initialize` gets a result echoing the client `protocolVersion` (default `2025-06-18`), `capabilities.tools`, `serverInfo.name` = upstream name, and `instructions` with that text; no `Mcp-Session-Id` is issued. `tools/list` gets `{ tools: [] }`. `tools/call` gets a result with `isError: true` and one text item with that text. `ping` gets `{}`. Any other method gets JSON RPC error `-32001` with that text. Notifications get no entry; notifications only gives 202.
  - GET and DELETE: 405 with `Allow: POST`. A POST body that is not JSON RPC: 403 `{"error":"missing_credential"}` with that text in `error_description`.
  - The audit status stays `missing_credential`. After entering the credential, the owner has to refresh the connector in ChatGPT to see the upstream tools.

## Constraints
- POST body limit is `PROXY_BODY_LIMIT` (default 10mb), set by `configureApp()` in `app/gateway/api/src/app-setup.ts`.

## Tests and verification
- `app/gateway/api/src/mcp/proxy-headers.spec.ts` (unit)
- `app/gateway/api/test/mcp-proxy.e2e-spec.ts` (database, fake MCP server): stateless JSON, SSE reply with upstream credential, session id both ways, GET stream with `Last-Event-ID` kept open past the timeout, DELETE, unreachable upstream, header timeout 504, upstream 401 mapped to 502
- `app/gateway/api/test/mcp-upstream-quirks.e2e-spec.ts` (database, fake MCP servers): one fake per known upstream; b2b and ponude stateless bearer with the upstream's own Host header, djia-builder Basic and POST only with a foreign Origin never forwarded, project_manager session id on POST and GET with SSE replies
- `app/gateway/api/test/mcp-credentials.e2e-spec.ts` (database, fake MCP server): owner's bearer, basic and api_key secrets received upstream, another user's upstream refused with 403 and no upstream request, missing credential answered locally (tools/call isError with the text, initialize, empty tools/list, GET 405), body over 100kb
- `app/gateway/api/src/mcp/missing-credential.spec.ts` (unit): replies per method, batch, notifications, GET, DELETE, invalid body
- `app/gateway/api/src/mcp/tool-calls.spec.ts`, `app/gateway/api/src/mcp/rate-limiter.spec.ts` (unit)
- `app/gateway/api/src/mcp/audit-log.spec.ts` (unit), `app/gateway/api/test/mcp-audit.e2e-spec.ts` (database): rows hold only the audit columns and no argument, response or token text; statuses for missing credential, unreachable upstream and rate limit; a missing table still returns 200
- `app/gateway/api/src/connection-log.spec.ts`, `connection-log-store.spec.ts`, `src/mcp/upstream-error.spec.ts` (unit), `app/gateway/api/test/mcp-connection-log.e2e-spec.ts` (database): one row per request with no argument or token text, the ECONNREFUSED reason for a closed port, NULL status without a response, nothing stored for OAuth routes
- `app/gateway/api/test/mcp-rate-limit.e2e-spec.ts` (database, fake MCP server): 60 calls including a batch pass, `tools/list` not counted, the 61st gets 429 without reaching the upstream, other users unaffected
