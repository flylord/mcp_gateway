# What OpenAI documents about ChatGPT token endpoint auth under CIMD

Checked 2026-12-17. Primary source: the OpenAI Authentication page, [developers.openai.com/plugins/build/auth.md](https://developers.openai.com/plugins/build/auth.md), with the same content at [developers.openai.com/apps-sdk/build/auth](https://developers.openai.com/apps-sdk/build/auth). The page shows no "last updated" date.

## What do OpenAI docs say about CIMD, private_key_jwt and AS requirements?

### Takeaway
For CIMD, ChatGPT supports two token endpoint methods: `none` (a public client using PKCE) and `private_key_jwt`. The AS must advertise which methods it accepts in `token_endpoint_auth_methods_supported`.

### Cited Findings
- "`token_endpoint_auth_methods_supported`: include the token endpoint authentication methods your authorization server accepts. This applies to CIMD, DCR, and predefined OAuth clients. For CIMD, ChatGPT supports `none` for public-client token exchange and `private_key_jwt` for signed client assertion token exchange." [Auth](https://developers.openai.com/plugins/build/auth.md)
- "`none`: use this public-client flow when your token endpoint supports PKCE-based authorization-code exchange without client authentication. ChatGPT does not store a per-client secret." [Auth](https://developers.openai.com/plugins/build/auth.md)
- "`private_key_jwt`: use this signed client assertion flow when your token endpoint requires client authentication. ... ChatGPT signs token requests server-side with a managed private key and `kid`; your authorization server verifies the assertion against the public JWKS." [Auth](https://developers.openai.com/plugins/build/auth.md)
- "support CIMD with `none` or `private_key_jwt`, support DCR when needed, and echo the `resource` parameter into issued tokens." [Auth](https://developers.openai.com/plugins/build/auth.md)
- `client_id_metadata_document_supported: true` enables CIMD. "ChatGPT prioritizes CIMD when it is available, but the plugin builder can choose DCR". `code_challenge_methods_supported` "must include `S256`". [Auth](https://developers.openai.com/plugins/build/auth.md)
- ChatGPT does "not support machine-to-machine OAuth grants such as client credentials, service accounts, or JWT bearer assertions". [Auth](https://developers.openai.com/plugins/build/auth.md)
- Live `https://chatgpt.com/oauth/client.json` (fetched 2026-12-17): `token_endpoint_auth_method: "private_key_jwt"`, `token_endpoint_auth_methods_supported: ["none","private_key_jwt"]`, `grant_types: ["authorization_code","refresh_token","urn:ietf:params:oauth:grant-type:jwt-bearer"]`, `token_endpoint_auth_signing_alg: "RS256"`, `jwks_uri: "https://chatgpt.com/oauth/jwks.json"`, `redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"]`, `client_ip_ranges_uri: "https://openai.com/chatgpt-connectors-oauth.json"`. [client.json](https://chatgpt.com/oauth/client.json)
- Live JWKS: a single RSA key, `kid: "cimd-20260428030119"`, `alg: RS256`, `use: sig`. [jwks.json](https://chatgpt.com/oauth/jwks.json)
- The August 2026 changelog entry "Stable OAuth callbacks and CIMD client IDs" says CIMD apps can use `https://chatgpt.com/oauth/client.json` as a stable client ID. I found no changelog entry for `private_key_jwt` itself. [Changelog](https://developers.openai.com/plugins/changelog)

### Inferences
- The kid timestamp suggests the signing key was created on 2026-04-28. This is an inference from the name only.
- `jwt-bearer` appears in `grant_types`, but the docs say ChatGPT does not support JWT bearer assertion grants. The metadata and the prose do not match. This does not affect `/token` client authentication.

### Gaps
- I found no help.openai.com article that adds anything here.

## How does ChatGPT choose the method? What does it send if the AS advertises only ["none"]?

### Takeaway
ChatGPT takes the intersection of its own methods and the AS's `token_endpoint_auth_methods_supported`. It uses `private_key_jwt` only when that method is in the intersection. If the AS advertises only `["none"]`, the intersection is `{none}`. By the documented rule, ChatGPT then sends a public client request: client_id plus PKCE code_verifier, with no client_assertion.

### Cited Findings
- "ChatGPT is adopting the CIMD transition proposed in MCP SEP-3149. Its production CIMD document publishes `token_endpoint_auth_methods_supported` as an array of methods that ChatGPT can use, with no preference order. During the transition, it also publishes the legacy singular `token_endpoint_auth_method` as a preference" [Auth](https://developers.openai.com/plugins/build/auth.md)
- "... authorization server metadata lists the methods your token endpoint accepts, while ChatGPT's CIMD document lists the methods ChatGPT can use. ChatGPT selects a method from the intersection of those sets. When the singular legacy preference is in the intersection, ChatGPT uses it for compatibility with authorization servers that still treat the singular field as binding. Otherwise, ChatGPT can use another method in the intersection." [Auth](https://developers.openai.com/plugins/build/auth.md)
- "Authorization servers that read the plural CIMD field should accept any method in the intersection unless local security policy disallows that method for the client. They must reject methods outside the intersection. The `client_id` URL stays stable and does not use query parameters to select a method-specific document." [Auth](https://developers.openai.com/plugins/build/auth.md)

### Inferences
- If the AS advertises `["none","private_key_jwt"]` or `["private_key_jwt"]`, ChatGPT uses `private_key_jwt`, because the legacy preference is in the intersection.
- If the AS advertises only `["none"]`, ChatGPT uses `none`. The doc says ChatGPT "can use" another method in the intersection, so this is the documented rule, not an observed request.
- If the AS omits the field, RFC 8414 defaults it to `client_secret_basic`, and the intersection is empty. The docs do not say what ChatGPT does then.
- An AS that advertises only `none` "must reject" a request that carries a client_assertion, because that method is outside the intersection.

### Gaps
- The docs do not show a captured /token request, so I cannot confirm the behaviour by observation.
- The docs do not say what happens when the intersection is empty or when the AS metadata omits the field.

## Is client_assertion sent on refresh_token grants too?

### Takeaway
Not documented. The docs say "ChatGPT signs token requests", which does not single out a grant.

### Cited Findings
- "ChatGPT signs token requests server-side with a managed private key and `kid`" [Auth](https://developers.openai.com/plugins/build/auth.md)
- "Access and refresh tokens can still expire or rotate normally." [Auth](https://developers.openai.com/plugins/build/auth.md)
- client.json lists `refresh_token` among `grant_types`. [client.json](https://chatgpt.com/oauth/client.json)

### Inferences
- Under `private_key_jwt`, RFC 7523 and OAuth practice authenticate the client on every token endpoint request. The general wording "token requests" fits that, so a refresh would likely carry an assertion too. Under `none`, no assertion is sent on any grant. These are inferences, not documented facts.

### Gaps
- No OpenAI source says explicitly which grants carry the assertion, or whether the method chosen at authorization is reused at refresh.
