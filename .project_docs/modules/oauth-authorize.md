# OAuth authorize endpoint

## Responsibility

Validates `GET /authorize`, keeps the request server side until login, then issues a single use authorization code for an authenticated user with a grant for the upstream. Does not render a login page, hold sessions, or verify passwords (PM task 497).

## Key files

- `app/api/src/oauth/authorize.ts`: `AuthorizationService` (`start`, `pending`, `complete`), `UpstreamGrants`, `UPSTREAM_GRANTS`, `AuthenticatedUser`
- `app/api/src/oauth/authorize.controller.ts`: `GET /authorize`
- `app/api/src/oauth/authorize.provider.ts`: Nest providers
- `app/api/src/oauth/pending-authorizations.ts`: `PendingAuthorizations`, in memory, 10 minute TTL, opaque 43 character id
- `app/api/src/oauth/auth-codes.ts`: `AuthCodeStore`, `AUTH_CODE_STORE`, `InMemoryAuthCodeStore` (codes stored by SHA-256 hash, 60 second TTL, single use `consume`)

## Flow

1. `start(query)`: `client_id` and `redirect_uri` checked through `ClientMetadataResolver.assertRedirectUri` ([oauth-cimd.md](oauth-cimd.md)). Failure gives HTTP 400 JSON `{ error, error_description, iss }`, never a redirect.
2. Other errors redirect to `redirect_uri` with `error`, `error_description`, `state` (if given) and `iss`: `unsupported_response_type` (not `code`), `invalid_request` (missing `state`, `code_challenge` not 43 base64url characters, method not `S256`, any parameter repeated), `invalid_target` (`resource` is not exactly `<issuer>/mcp/<known upstream>`).
3. Valid request: stored in `PendingAuthorizations`, 302 to `<issuer>/login?request=<id>`. Responses carry `Cache-Control: no-store`.
4. Seam for login: `pending(id)` reads the request without consuming it (for showing the client name); `complete(id, user)` consumes it, checks `UpstreamGrants.isAllowed(user.id, upstream)` and returns the client redirect URL with either `code`, `state`, `iss` or `error=access_denied`, `state`, `iss`. Unknown or expired ids throw `PendingAuthorizationNotFound`.

## Wiring gaps

- `UPSTREAM_GRANTS` defaults to deny all; a database backed implementation (`user_upstreams`) is not written yet.
- `AUTH_CODE_STORE` is in memory, not the `auth_codes` table. Both stores are lost on restart.

## Tests

`app/api/src/oauth/authorize.spec.ts`, `app/api/test/authorize.e2e-spec.ts` (fake fetcher, fake grants, fake user passed to `complete`).
