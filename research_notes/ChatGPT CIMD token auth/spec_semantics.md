# Spec semantics: CIMD client with token_endpoint_auth_method "private_key_jwt" and token_endpoint_auth_methods_supported ["none","private_key_jwt"]

Versions checked (17 December 2026):
- draft-ietf-oauth-client-id-metadata-document-03, 2 November 2026 (expires 6 May 2027).
- OpenID Connect RP Metadata Choices 1.0, Final, 25 March 2026.
- MCP specification 2025-11-25 and 2026-07-28 (latest stable), plus the ext-auth "OAuth Client Credentials" extension 2026-07-28.
- RFC 7591, RFC 8414, RFC 7523.

## 1. What the latest CIMD draft says about token_endpoint_auth_method, private_key_jwt, jwks_uri, public clients, and token_endpoint_auth_methods_supported

### Takeaway
In draft-03, `token_endpoint_auth_methods_supported` IS a defined client metadata field (imported from OpenID RP Metadata Choices 1.0) and is the preferred field. The draft's own non-normative example uses exactly `["none", "private_key_jwt"]` and says an AS that does not support private_key_jwt treats the client as public, while an AS that does support it MUST require private_key_jwt.

### Cited Findings
- Section 4.1 "Credential and Key Material Restrictions": "the token_endpoint_auth_method and token_endpoint_auth_methods_supported properties MUST NOT include client_secret_post, client_secret_basic, client_secret_jwt, or any other method based around a shared symmetric secret"; "private key material MUST NOT be included in the Client ID Metadata Document; only public keys, such as those published via the jwks or jwks_uri properties, are permitted". [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5 "Client Authentication": "A client SHOULD use the token_endpoint_auth_methods_supported ([OpenID.RPMetadataChoices]) property to advertise which client authentication methods the client supports, even if the value is only ["none"]." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "For backwards compatibility, if the token_endpoint_auth_methods_supported property is not present, an authorization server MAY read the singular token_endpoint_auth_method (Section 2 of [RFC7591]) property to determine whether the client supports a method acceptable to the authorization server. The token_endpoint_auth_method property is NOT RECOMMENDED as it prevents a client from presenting a single Client ID Metadata Document to authorization servers that may have different client authentication requirements, as well as preventing a client from evolving authentication methods over time." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "If the client presents both the token_endpoint_auth_methods_supported property and the token_endpoint_auth_method property, then the value in token_endpoint_auth_method MUST be included within token_endpoint_auth_methods_supported per Section 2 of [OpenID.RPMetadataChoices]." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "When a Client ID Metadata Document contains neither the token_endpoint_auth_method property ([RFC7591]) nor the token_endpoint_auth_methods_supported property [...], the authorization server MUST assume the token endpoint authentication method of none. If the authorization server has determined the client's token endpoint authentication method to be none, and the client includes client authentication in a token request, the authorization server MUST reject the request with invalid_client." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "Authorization servers MUST NOT apply the default value of token_endpoint_auth_method defined in Section 2 of [RFC7591], as that default is client_secret_basic, which cannot be used with Client ID Metadata Documents, see Section 4.1." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "Authorization servers MUST recognise the presence of the token_endpoint_auth_methods_supported property, even if they do not otherwise implement [OpenID.RPMetadataChoices]." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "An authorization server SHOULD select one of the values in token_endpoint_auth_methods_supported that it supports, and SHOULD NOT consider it an error that it does not support the remaining values, as described in Section 4 of [OpenID.RPMetadataChoices]." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "When an authorization server does not support any of the token endpoint authentication methods declared in the Client ID Metadata Document, the authorization server MUST abort the authorization request and token requests with invalid_client." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "An authorization server MAY restrict the supported methods of client authentication based on its own policies, and SHOULD advertise the supported methods of client authentication in the authorization server metadata by using the property token_endpoint_auth_methods_supported as defined in [RFC8414]." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "Additionally, the Client ID Metadata Document MUST include either jwks or jwks_uri properties, if neither are present, the Authorization Request must return an error of invalid_client." (in the paragraph on JWT based methods such as private_key_jwt; also requires algorithm allowlists and recommends `typ` `client-authentication+jwt`). [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5: "When a client declares private_key_jwt as a token endpoint auth method and the authorization server supports this method, the authorization server MUST require client authentication according to Section 2.2 of [RFC7523] using a corresponding key discovered from the client's metadata document." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Section 5.1 (non-normative) uses `"token_endpoint_auth_methods_supported": ["none", "private_key_jwt"]` with a `jwks_uri`, and says: "If the authorization server does not support private_key_jwt, then the token endpoint authentication method to be used by the client must be none and the client will be a public client. If the authorization server does support private_key_jwt client authentication, then the client should use the private_key_jwt token endpoint authentication method. If the client were to use none then the authorization server may reject the request with invalid_client. This means the client may either be a public client or confidential client, dependent on the token endpoint authentication method selected for use." [draft-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- OpenID RP Metadata Choices 1.0 Section 2 defines client metadata `token_endpoint_auth_methods_supported` as "JSON array containing a list of the Client Authentication methods supported by the Client" and says "If a token_endpoint_auth_method metadata parameter is also present, its value MUST be in the list." Section 4: the AS "SHOULD use one of the choices that it does support" and rejects with `invalid_client_metadata` only "when none of the client-provided values are supported." [OpenID RP Metadata Choices 1.0](https://openid.net/specs/openid-connect-rp-metadata-choices-1_0.html)

### Inferences
- The metadata in question (`token_endpoint_auth_method: "private_key_jwt"` plus `token_endpoint_auth_methods_supported: ["none","private_key_jwt"]`) is valid under draft-03: the singular value is in the list, no symmetric method is listed. It is only valid if `jwks` or `jwks_uri` is present.
- Because the plural field is present, draft-03 makes the plural field the governing one; the singular field is a backwards compatibility fallback the AS "MAY" read only when the plural one is absent. So the singular "private_key_jwt" is not a binding default for an AS that recognises the plural field.
- An AS that does not implement private_key_jwt selecting "none" is exactly the behaviour draft-03 Section 5 and 5.1 describe. An AS that DOES advertise and support private_key_jwt is bound by "MUST require client authentication according to Section 2.2 of [RFC7523]".

### Gaps
- Section 5.1 is non-normative; the normative basis for picking "none" is the SHOULD to select a supported value from the list.
- Draft-03 does not state whether the AS's choice should be fixed per client across requests; consistency is inferred, not quoted.

## 2. MCP authorization spec (2025-11-25 and 2026-07-28)

### Takeaway
MCP adds nothing stricter than the CIMD draft: private_key_jwt is a client MAY, and no MCP text requires an AS to support private_key_jwt for CIMD clients. Both MCP revisions still cite CIMD draft-00, not draft-03.

### Cited Findings
- 2025-11-25 Overview: "Authorization servers MUST implement OAuth 2.1 with appropriate security measures for both confidential and public clients." and "Authorization servers and MCP clients SHOULD support OAuth Client ID Metadata Documents (draft-ietf-oauth-client-id-metadata-document-00)." [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- 2025-11-25 CIMD "Implementation Requirements", for clients: "Clients MAY use private_key_jwt for client authentication (e.g., for requests to the token endpoint) with appropriate JWKS configuration as described in Section 6.2 of Client ID Metadata Document". The AS list contains fetch, client_id match, caching, redirect URI validation and JSON validation, and says nothing about token endpoint auth method. Its example document uses `"token_endpoint_auth_method": "none"`. [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- 2025-11-25 Token Theft: "For public clients, authorization servers MUST rotate refresh tokens". [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- 2026-07-28 (latest stable) keeps the same private_key_jwt MAY line and the `"token_endpoint_auth_method": "none"` example on the client registration page, still linking CIMD draft-00, and marks Dynamic Client Registration as deprecated, "retained for backwards compatibility with authorization servers that do not support Client ID Metadata Documents". [MCP 2026-07-28 client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration.md); [MCP 2026-07-28 authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/index)
- The ext-auth "OAuth Client Credentials" extension (stable, 2026-07-28) covers the machine to machine `client_credentials` grant with pre-registered credentials: "Clients MUST authenticate using one of these methods: JWT Authentication (RECOMMENDED) [RFC 7523 Section 2.2] ... Client Secret", and AS metadata "MUST include" `token_endpoint_auth_methods_supported` with at least `private_key_jwt` or `client_secret_basic`. It does not apply to the authorization code flow with CIMD. [ext-auth client credentials](https://github.com/modelcontextprotocol/ext-auth/blob/main/specification/stable/oauth-client-credentials/2026-07-28/oauth-client-credentials.mdx)

### Inferences
- An MCP gateway AS that supports only "none" (public client plus PKCE) for authorization code CIMD clients is within MCP 2025-11-25 and 2026-07-28 requirements.
- The client credentials extension's private_key_jwt requirement is optional and irrelevant to ChatGPT's user facing authorization code flow.

### Gaps
- I did not find an MCP SEP that mandates AS support for private_key_jwt with CIMD in the core spec.

## 3. RFC 7591 / RFC 8414 / RFC 7523: how a client chooses a method

### Takeaway
RFC 8414 lets the AS advertise its methods; RFC 7591's singular field is a "requested" method that the AS MAY replace. The client should pick a method that appears in the AS's `token_endpoint_auth_methods_supported`.

### Cited Findings
- RFC 7591 Section 2: `token_endpoint_auth_method` is a "String indicator of the requested authentication method for the token endpoint." "none": "The client is a public client as defined in OAuth 2.0, Section 2.1, and does not have a client secret." "If unspecified or omitted, the default is "client_secret_basic"". [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html)
- RFC 7591 Section 2: "The authorization server MAY reject any requested client metadata values by replacing requested values"; Section 3.2.1: "The authorization server MAY reject or replace any of the client's requested metadata values". [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html)
- RFC 8414 Section 2, `token_endpoint_auth_methods_supported`: "OPTIONAL. JSON array containing a list of client authentication methods supported by this token endpoint. [...] If omitted, the default is "client_secret_basic"". [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414.txt)
- RFC 7523 Section 2.2: JWT client auth uses `client_assertion_type` "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" and a `client_assertion` that "MUST NOT contain more than one JWT." [RFC 7523](https://www.rfc-editor.org/rfc/rfc7523.txt)

### Inferences
- An AS that wants to be treated as "none only" should publish `token_endpoint_auth_methods_supported: ["none"]` in its RFC 8414 metadata. Omitting the field means "client_secret_basic" by RFC 8414 default, which is wrong for a CIMD AS.
- A client offering both methods should then use "none" (no client_assertion, PKCE only). If it still sends a client_assertion to an AS that has determined the method to be none, draft-03 says the AS "MUST reject the request with invalid_client".

### Gaps
- No RFC text defines client side selection logic explicitly; it follows from the AS metadata semantics and draft-03 Section 5.1.

## 4. Is an AS that ignores the singular default and treats the client as public compliant? Risks?

### Takeaway
Yes, if the AS does not support private_key_jwt and says so in its metadata: draft-03 says the AS SHOULD select a supported value from `token_endpoint_auth_methods_supported` and SHOULD NOT treat the unsupported one as an error, and RFC 7591 lets the AS replace requested values. It is NOT compliant for an AS that advertises private_key_jwt support to then accept "none" from this client.

### Cited Findings
- AS SHOULD select a supported value and SHOULD NOT treat others as an error; singular field only read when plural absent; MUST abort with invalid_client only when none of the declared methods are supported. [draft-03 Section 5](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- "When a client declares private_key_jwt [...] and the authorization server supports this method, the authorization server MUST require client authentication according to Section 2.2 of [RFC7523]". [draft-03 Section 5](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.txt)
- Public clients: MCP requires refresh token rotation ("For public clients, authorization servers MUST rotate refresh tokens"). [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- Localhost impersonation risk exists with CIMD regardless of auth method; the AS "MUST clearly display the redirect URI hostname during authorization". [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

### Inferences
- Risks of treating the client as public: (a) the code exchange is protected only by PKCE plus exact redirect URI match, not by proof of key possession, so anyone who knows the public client_id and obtains a code and verifier could redeem it; with ChatGPT's fixed HTTPS redirect URI on chatgpt.com this is mitigated by exact match and PKCE S256. (b) Refresh tokens are not sender bound, so rotation (which this gateway does) is mandatory. (c) If the AS later enables private_key_jwt and advertises it, it must then require it for this client, otherwise it breaks draft-03's MUST.
- Rejecting the client outright because its singular field is "private_key_jwt" is the non-compliant option: draft-03 explicitly lets the AS pick "none" from the list.

### Gaps
- No primary source found stating what ChatGPT itself does at the token endpoint when the AS advertises only "none"; that belongs to the ChatGPT behaviour research, not the spec.
