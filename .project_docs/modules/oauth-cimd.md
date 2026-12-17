# OAuth client registration (CIMD)

## Responsibility
Resolves and validates ChatGPT's Client ID Metadata Document. Only `client_id` URLs on `https://chatgpt.com/oauth/...` are accepted. DCR is off (no `registration_endpoint`). The authorize endpoint that will call this does not exist yet.

## Entry points and key files
- `app/gateway/api/src/oauth/client-metadata.ts`: `isAllowedClientId`, `ClientMetadataResolver`, `ClientRegistrationError`, `Fetcher` type
- `app/gateway/api/src/oauth/client-metadata.provider.ts`: `CLIENT_METADATA_FETCHER` token (default global `fetch`) and the `ClientMetadataResolver` provider, registered in `AppModule.forRoot`

## Behavior
- `isAllowedClientId(id)`: true only for a canonical URL (`new URL(id).href === id`) with scheme https, host exactly `chatgpt.com`, no port, no userinfo, no fragment, path under `/oauth/` with something after it.
- `resolve(clientId)`: rejects disallowed ids without fetching; returns a cached document while fresh (default TTL 1 hour, option `ttlMs`); concurrent calls share one fetch; failures are not cached.
- Fetch: `redirect: 'error'`, `Accept: application/json`, timeout 5 s (option `timeoutMs`). Requires status 200, a JSON content type and a body of at most 64 KiB.
- Document rules: JSON object, `client_id` equal to the fetched URL, non empty `redirect_uris` of https URLs, `token_endpoint_auth_method` absent or `none`, or `token_endpoint_auth_methods_supported` containing `none` (ChatGPT declares `private_key_jwt` as default but supports `none`). Result `ClientMetadata { clientId, clientName, redirectUris }`.
- `assertRedirectUri(clientId, redirectUri)`: exact string match against `redirect_uris`.
- Errors are `ClientRegistrationError` with `code` `invalid_client` (id, fetch or document problems) or `invalid_request` (unregistered `redirect_uri`).

## Tests and verification
- `app/gateway/api/src/oauth/client-metadata.spec.ts`: unit tests with a fake fetcher, never the real chatgpt.com
- `app/gateway/api/test/client-metadata.e2e-spec.ts`: DI wiring, fetcher overridden through `CLIENT_METADATA_FETCHER`
