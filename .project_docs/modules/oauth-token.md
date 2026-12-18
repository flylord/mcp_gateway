# OAuth token endpoint and access tokens

## Responsibility
`POST /token` for the `authorization_code` and `refresh_token` grants, issuing access JWTs and rotating refresh tokens. Also the access token verifier for the MCP proxy (not wired to any route yet).

## Key files
- `app/gateway/api/src/oauth/token.ts`: `TokenService.exchange(form)`
- `app/gateway/api/src/oauth/token.controller.ts`: `POST /token` (form or JSON body), `Cache-Control: no-store`, `Pragma: no-cache`
- `app/gateway/api/src/oauth/token.provider.ts`: Nest providers
- `app/gateway/api/src/oauth/jwt.ts`: `signJwt`, `verifyJwt` (HS256 only, header `typ` `at+jwt`), `JwtError`
- `app/gateway/api/src/oauth/access-tokens.ts`: `AccessTokenIssuer`, `AccessTokenVerifier`, `InvalidAccessToken`, `ACCESS_TOKEN_TTL_SECONDS` (3600)
- `app/gateway/api/src/oauth/refresh-tokens.ts`: `DbRefreshTokenStore` (`issue`, `rotate`, `revokeFamily`)

## Client authentication
Public clients only. A request carrying `client_assertion`, `client_assertion_type` or `client_secret` gets 401 `invalid_client` (CIMD draft-03, Section 5.1). ChatGPT sends none of them because discovery advertises only `none`.

## authorization_code
Requires `code`, `code_verifier` (43 to 128 unreserved characters), `client_id`, `redirect_uri`. The code is consumed first (single use), then PKCE S256, client and redirect URI must match the code; optional `resource` must equal the code's. The user must be active and still own the upstream. Errors: 400 `invalid_request`, `invalid_grant`, `unsupported_grant_type`; repeated parameters give `invalid_request`.

## refresh_token
Requires `refresh_token`, `client_id`. `rotate` marks the token used with one conditional `UPDATE`; reuse of a rotated token revokes the whole family (`invalid_grant`). A client or resource mismatch, a disabled user or an upstream the user no longer owns also revokes the family. Success issues a new refresh token in the same family.

## Tokens
- Access JWT claims: `iss`, `aud` (= resource `<issuer>/mcp/<name>`), `sub` (user id), `client_id`, `scope` (if any), `iat`, `exp` (1 hour), `jti`, `gen` (`users.token_generation` at issue time). Signed with `GATEWAY_JWT_SIGNING_KEY`.
- Refresh tokens: 32 random bytes base64url, stored as SHA-256 hash in `refresh_tokens`, 30 days by database clock. Issuing deletes rows expired for more than a day.
- `AccessTokenVerifier.verify(token, resource)`: checks signature, `exp`, `aud`, `iss`, then that the user exists, is not disabled and `gen` equals the current `token_generation`. Throws `InvalidAccessToken`; returns `{ userId, clientId, resource, scope }`.
- `tokens:revoke-all` and `user:disable` increment `token_generation`, so issued access tokens fail verification at once.

## Tests
`app/gateway/api/src/oauth/jwt.spec.ts`, `app/gateway/api/test/token.e2e-spec.ts`.
