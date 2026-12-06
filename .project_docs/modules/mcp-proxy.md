# MCP proxy

## Responsibility
Transparent passthrough from `/mcp/<name>` to the upstream `url` from `upstreams.yaml`, after `McpAuthGuard` (see [mcp-access.md](mcp-access.md)). Does not parse, filter or log MCP content.

## Entry points and key files
- `app/api/src/mcp/mcp.controller.ts`: `McpController.handle`, looks up the upstream, asks `UPSTREAM_AUTHORIZATION` for the credential, calls `McpProxy.forward`
- `app/api/src/mcp/mcp-proxy.ts`: `McpProxy.forward(target, req, res)`, returns `relayed` (with status), `unreachable`, `timeout` or `credential_rejected`
- `app/api/src/mcp/proxy-headers.ts`: `requestHeaders()`, `responseHeaders()`
- `app/api/src/mcp/upstream-authorization.ts`: `UpstreamAuthorization` interface, `UPSTREAM_AUTHORIZATION` token and `DbUpstreamAuthorization` (registered in `mcp.provider.ts`)

## Behavior
1. Any method is forwarded with global `fetch` (`redirect: manual`); POST sends `req.rawBody` byte for byte. `main.ts` creates the app with `rawBody: true`; without it the proxy falls back to the unread stream or `JSON.stringify(req.body)`.
2. Request headers sent: only `Content-Type`, `Accept`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `Last-Event-ID`, plus `Authorization` from `UpstreamAuthorization`. The incoming gateway token, `Origin` and cookies are never sent.
3. Response: upstream status unchanged; headers `Content-Type`, `Mcp-Session-Id`, `Mcp-Protocol-Version`; for `text/event-stream` also `Cache-Control: no-cache` and `X-Accel-Buffering: no`. Headers are flushed at once and the body is piped without buffering (JSON and SSE, including the long lived GET stream).
4. Client disconnect aborts the upstream request.
5. Connection failure before a response: 502 `{"error":"upstream_unavailable"}`, no upstream URL in the body.
6. No response headers within `UPSTREAM_TIMEOUT_MS` (default 30000): the request is aborted and the client gets 504 `{"error":"upstream_timeout"}`. The timer is cleared once headers arrive, so long lived SSE streams are never cut.
7. Upstream 401 is not relayed (it would start a new OAuth flow in ChatGPT): the body is discarded and the client gets 502 `{"error":"upstream_credential_rejected"}`, without `WWW-Authenticate`. Other upstream statuses (404, 405, ...) pass through unchanged.

## Credential injection
- `shared`: the secret is the env variable named by `auth.secret_env`.
- `per_user`: the row in `user_credentials` for (user, upstream), decrypted with `GATEWAY_ENCRYPTION_KEY` via `open()` from `app/api/src/crypto/secret-box.ts`. `key_version` is not read yet. Rows are written by a later task (user credential page).
- `bearer` sends `Bearer <secret>`; `basic` sends `Basic base64(<secret>)`, the secret being `user:password`.
- No secret found: `{ kind: 'missing' }`, and the controller answers 403 `{"error":"missing_credential"}` without calling the upstream. A later task turns this into a tool error with a link.

## Constraints
- POST body limit is `PROXY_BODY_LIMIT` (default 10mb), set by `configureApp()` in `app/api/src/app-setup.ts`.
- No rate limit or audit yet.

## Tests and verification
- `app/api/src/mcp/proxy-headers.spec.ts` (unit)
- `app/api/test/mcp-proxy.e2e-spec.ts` (database, fake MCP server): stateless JSON, SSE reply with upstream credential, session id both ways, GET stream with `Last-Event-ID` kept open past the timeout, DELETE, unreachable upstream, header timeout 504, upstream 401 mapped to 502
- `app/api/test/mcp-credentials.e2e-spec.ts` (database, fake MCP server): shared and per user, bearer and basic headers received upstream, missing credential 403, body over 100kb
