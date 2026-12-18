# OAuth authorize endpoint

## Responsibility

Validates `GET /authorize`, keeps the request server side until login, then issues a single use authorization code for an authenticated user who owns the upstream. The login page itself is in [login.md](login.md).

## Key files

- `app/gateway/api/src/oauth/authorize.ts`: `AuthorizationService` (`start`, `pending`, `complete`), `UpstreamGrants`, `UPSTREAM_GRANTS`, `AuthenticatedUser`
- `app/gateway/api/src/oauth/authorize.controller.ts`: `GET /authorize`
- `app/gateway/api/src/oauth/authorize.provider.ts`: Nest providers
- `app/gateway/api/src/oauth/pending-authorizations.ts`: `PendingAuthorizations`, in memory, 10 minute TTL, opaque 43 character id
- `app/gateway/api/src/oauth/auth-codes.ts`: `AuthCodeStore`, `AUTH_CODE_STORE`, `DbAuthCodeStore` (wired: `auth_codes` table, SHA-256 hash as key, `expires_at` 60 s after insert by database clock, `consume` marks `used_at` with one conditional `UPDATE` so a code works once), `InMemoryAuthCodeStore` (unit tests only)
- `app/gateway/api/src/oauth/db-grants.ts`: `DbUpstreamGrants`, wired as `UPSTREAM_GRANTS`, allows a user only for an upstream whose `owner_id` is that user

## Flow

1. `start(query)`: `client_id` and `redirect_uri` checked through `ClientMetadataResolver.assertRedirectUri` ([oauth-cimd.md](oauth-cimd.md)). Failure gives HTTP 400 JSON `{ error, error_description, iss }`, never a redirect.
2. Other errors redirect to `redirect_uri` with `error`, `error_description`, `state` (if given) and `iss`: `unsupported_response_type` (not `code`), `invalid_request` (missing `state`, `code_challenge` not 43 base64url characters, method not `S256`, any parameter repeated), `invalid_target` (`resource` is not exactly `<issuer>/mcp/<known upstream>`).
3. Valid request: stored in `PendingAuthorizations`, 302 to `<issuer>/login?request=<id>`. Responses carry `Cache-Control: no-store`.
4. Seam for login: `pending(id)` reads the request without consuming it (for showing the client name); `complete(id, user)` consumes it, checks `UpstreamGrants.isAllowed(user.id, upstream)` and returns the client redirect URL with either `code`, `state`, `iss` or `error=access_denied`, `state`, `iss`. Unknown or expired ids throw `PendingAuthorizationNotFound`.

## Limits

- `PendingAuthorizations` is in memory: pending requests are lost on restart.
- Issuing a code also deletes `auth_codes` rows expired for more than a day.

## Tests

`app/gateway/api/src/oauth/authorize.spec.ts`, `app/gateway/api/test/authorize.e2e-spec.ts` (fake fetcher; real users and owned upstreams on the test database; checks the stored hash, 60 s TTL, single use and expiry).
