# OAuth discovery

## Responsibility
Publishes OAuth metadata so ChatGPT can find the gateway as authorization server, and answers every `/mcp/<name>` request with a 401 challenge. Authorize, token, login and token verification do not exist yet.

## Entry points and key files
- `app/api/src/oauth/discovery.ts`: pure builders `authorizationServerMetadata`, `protectedResourceMetadata`, `resourceUrl`, `resourceMetadataUrl`, `bearerChallenge`
- `app/api/src/oauth/discovery.controller.ts`: `DiscoveryController` under `/.well-known`
- `app/api/src/oauth/mcp-challenge.controller.ts`: `McpChallengeController`, all methods on `/mcp/:name`
- `app/api/src/config/gateway-config.token.ts`: `GATEWAY_CONFIG` injection token

## Interfaces
- `GET /.well-known/oauth-authorization-server` (RFC 8414): `issuer` = `GATEWAY_ISSUER`, `authorization_endpoint` `<issuer>/authorize`, `token_endpoint` `<issuer>/token`, `response_types_supported` `code`, grants `authorization_code` and `refresh_token`, `code_challenge_methods_supported` `S256`, `token_endpoint_auth_methods_supported` `none`, `client_id_metadata_document_supported: true`, `authorization_response_iss_parameter_supported: true`. No `registration_endpoint` (DCR off).
- `GET /.well-known/oauth-protected-resource` (RFC 9728): `resource` = issuer, `authorization_servers` = `[issuer]`, `bearer_methods_supported` `header`.
- `GET /.well-known/oauth-protected-resource/mcp/:name`: same shape with `resource` `<issuer>/mcp/<name>`; 404 for a name not in `upstreams.yaml`.
- Any method on `/mcp/:name`: 404 for unknown names, otherwise 401 with `WWW-Authenticate: Bearer resource_metadata="<issuer>/.well-known/oauth-protected-resource/mcp/<name>"`. When an `Authorization: Bearer ...` header is present, `error="invalid_token", ` is added before `resource_metadata` and the JSON body is `{"error":"invalid_token"}`, else `{"error":"unauthorized"}`.

## Important constraints
- The `/authorize` and `/token` URLs are advertised but not yet implemented.
- `McpChallengeController` is a placeholder until token verification and the proxy exist.

## Tests and verification
- `app/api/src/oauth/discovery.spec.ts`
- `app/api/test/oauth-discovery.e2e-spec.ts`
