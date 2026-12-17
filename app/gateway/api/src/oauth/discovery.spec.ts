import { authorizationServerMetadata, bearerChallenge, protectedResourceMetadata, resourceUrl } from './discovery.js';

const issuer = 'https://gw.example.com';

describe('discovery', () => {
  it('describes the authorization server', () => {
    expect(authorizationServerMetadata(issuer)).toEqual({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
    expect(authorizationServerMetadata(issuer)).not.toHaveProperty('registration_endpoint');
  });

  it('describes a protected resource', () => {
    expect(protectedResourceMetadata(issuer, resourceUrl(issuer, 'b2b'))).toEqual({
      resource: `${issuer}/mcp/b2b`,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
    });
  });

  it('builds the WWW-Authenticate challenge', () => {
    const meta = `${issuer}/.well-known/oauth-protected-resource/mcp/b2b`;
    expect(bearerChallenge(issuer, 'b2b', false)).toBe(`Bearer resource_metadata="${meta}"`);
    expect(bearerChallenge(issuer, 'b2b', true)).toBe(`Bearer error="invalid_token", resource_metadata="${meta}"`);
  });
});
