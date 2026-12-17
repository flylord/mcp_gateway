export function resourceUrl(issuer: string, upstream: string): string {
  return `${issuer}/mcp/${upstream}`;
}

export function resourceMetadataUrl(issuer: string, upstream: string): string {
  return `${issuer}/.well-known/oauth-protected-resource/mcp/${upstream}`;
}

/** RFC 8414 metadata; no registration_endpoint because clients register through CIMD. */
export function authorizationServerMetadata(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** RFC 9728 metadata for one resource. */
export function protectedResourceMetadata(issuer: string, resource: string) {
  return { resource, authorization_servers: [issuer], bearer_methods_supported: ['header'] };
}

export function bearerChallenge(issuer: string, upstream: string, tokenPresented: boolean): string {
  const error = tokenPresented ? 'error="invalid_token", ' : '';
  return `Bearer ${error}resource_metadata="${resourceMetadataUrl(issuer, upstream)}"`;
}
