# OAuth discovery

## Responsibility
Publishes OAuth metadata so ChatGPT can find the gateway as authorization server and builds the `WWW-Authenticate` challenge used by the `/mcp/<name>` guard ([mcp-access.md](mcp-access.md)). Authorize, login and token: see their module pages.

## Entry points and key files
- `app/gateway/api/src/oauth/discovery.ts`: pure builders `authorizationServerMetadata`, `protectedResourceMetadata`, `resourceUrl`, `resourceMetadataUrl`, `bearerChallenge`
- `app/gateway/api/src/oauth/discovery.controller.ts`: `DiscoveryController` under `/.well-known`
- `app/gateway/api/src/config/gateway-config.token.ts`: `GATEWAY_CONFIG` injection token

## Interfaces
- `GET /.well-known/oauth-authorization-server` (RFC 8414): `issuer` = `GATEWAY_ISSUER`, `authorization_endpoint` `<issuer>/authorize`, `token_endpoint` `<issuer>/token`, `response_types_supported` `code`, grants `authorization_code` and `refresh_token`, `code_challenge_methods_supported` `S256`, `token_endpoint_auth_methods_supported` `none`, `client_id_metadata_document_supported: true`, `authorization_response_iss_parameter_supported: true`. No `registration_endpoint` (DCR off).
- `GET /.well-known/oauth-protected-resource` (RFC 9728): `resource` = issuer, `authorization_servers` = `[issuer]`, `bearer_methods_supported` `header`.
- `GET /.well-known/oauth-protected-resource/mcp/:name`: same shape with `resource` `<issuer>/mcp/<name>`; 404 for a name not in the `upstreams` table (`UpstreamStore.get()`).
- `bearerChallenge()` yields `WWW-Authenticate: Bearer resource_metadata="<issuer>/.well-known/oauth-protected-resource/mcp/<name>"`; with a presented token `error="invalid_token", ` is added before `resource_metadata`.

## Tests and verification
- `app/gateway/api/src/oauth/discovery.spec.ts`
- `app/gateway/api/test/oauth-discovery.e2e-spec.ts`
