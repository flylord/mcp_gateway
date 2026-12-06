# MCP proxy

## Responsibility
Transparent passthrough from `/mcp/<name>` to the upstream `url` from `upstreams.yaml`, after `McpAuthGuard` (see [mcp-access.md](mcp-access.md)). Does not parse, filter or log MCP content.

## Entry points and key files
- `app/api/src/mcp/mcp.controller.ts`: `McpController.handle`, looks up the upstream, asks `UPSTREAM_AUTHORIZATION` for the credential, calls `McpProxy.forward`
- `app/api/src/mcp/mcp-proxy.ts`: `McpProxy.forward(target, req, res)`, returns `relayed` (with status) or `unreachable`
- `app/api/src/mcp/proxy-headers.ts`: `requestHeaders()`, `responseHeaders()`
- `app/api/src/mcp/upstream-authorization.ts`: `UpstreamAuthorization` interface and `UPSTREAM_AUTHORIZATION` token; the registered `noUpstreamAuthorization` sends no credential (credential injection is a later task)

## Behavior
1. Any method is forwarded with global `fetch` (`redirect: manual`); POST sends `req.rawBody` byte for byte. `main.ts` creates the app with `rawBody: true`; without it the proxy falls back to the unread stream or `JSON.stringify(req.body)`.
2. Request headers sent: only `Content-Type`, `Accept`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `Last-Event-ID`, plus `Authorization` from `UpstreamAuthorization` when it returns a value. The incoming gateway token, `Origin` and cookies are never sent.
3. Response: upstream status unchanged; headers `Content-Type`, `Mcp-Session-Id`, `Mcp-Protocol-Version`; for `text/event-stream` also `Cache-Control: no-cache` and `X-Accel-Buffering: no`. Headers are flushed at once and the body is piped without buffering (JSON and SSE, including the long lived GET stream).
4. Client disconnect aborts the upstream request.
5. Connection failure before a response: 502 `{"error":"upstream_unavailable"}`, no upstream URL in the body. Upstream error statuses (401, 404, 405, ...) pass through unchanged for now.

## Constraints
- The Nest JSON body parser limit (100kb default) applies to POST bodies.
- No timeout, rate limit or audit yet.

## Tests and verification
- `app/api/src/mcp/proxy-headers.spec.ts` (unit)
- `app/api/test/mcp-proxy.e2e-spec.ts` (database, fake MCP server): stateless JSON, SSE reply with upstream credential, session id both ways, GET stream with `Last-Event-ID`, DELETE, unreachable upstream
