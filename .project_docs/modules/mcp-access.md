# MCP access check

## Responsibility
Decides whether a request to `/mcp/<name>` may pass to the upstream. An allowed request goes to the proxy, see [mcp-proxy.md](mcp-proxy.md).

## Entry points and key files
- `app/gateway/api/src/mcp/mcp-access.ts`: `McpAccess.check(name, authorization)`, returns `allowed` (with claims), `not_found`, `unauthorized` (challenge and error) or `forbidden`
- `app/gateway/api/src/mcp/mcp-auth.guard.ts`: `McpAuthGuard`, maps the result to HTTP and stores claims on `req.mcpClaims` (`McpRequest`)
- `app/gateway/api/src/mcp/mcp.controller.ts`: `McpController`, all methods on `/mcp/:name`, guarded, hands off to `McpProxy`
- `app/gateway/api/src/mcp/mcp.provider.ts`: `mcpProviders` (wires `AccessTokenVerifier` and `UPSTREAM_GRANTS`)

## Behavior
1. Name not in the `upstreams` table (or row invalid), via `UpstreamStore.get()`: 404.
2. No `Authorization: Bearer <token>`: 401, `WWW-Authenticate: Bearer resource_metadata="<issuer>/.well-known/oauth-protected-resource/mcp/<name>"`, body `{"error":"unauthorized"}`.
3. `AccessTokenVerifier.verify(token, <issuer>/mcp/<name>)` fails (signature, expiry, `iss`, `aud` not exactly this route, disabled user, revoked generation): 401 with `error="invalid_token"` in the challenge, body `{"error":"invalid_token"}`. A token for `/mcp/a` is rejected on `/mcp/b`.
4. The user does not own the upstream (`upstreams.owner_id`, checked by `DbUpstreamGrants`): 403 `{"error":"forbidden", ...}`.
5. Otherwise the handler runs with `req.mcpClaims` set.

## Tests and verification
- `app/gateway/api/src/mcp/mcp-access.spec.ts` (unit, fakes)
- `app/gateway/api/test/mcp-auth.e2e-spec.ts` (database)
- `app/gateway/api/test/oauth-discovery.e2e-spec.ts` (challenge headers)
