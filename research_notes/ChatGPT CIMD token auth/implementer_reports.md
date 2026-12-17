# Implementer reports: ChatGPT CIMD token endpoint authentication

## What does ChatGPT actually send at the token endpoint, and does it respect the AS metadata?

### Takeaway
The strongest field evidence (HarperFast/oauth #244, captured runs on 2026-09-30 and 2026-10-02) shows ChatGPT picks its method from the AS metadata: when the AS advertises `none` and `private_key_jwt`, it sends a `client_assertion` on the code exchange and every refresh; when the AS advertises only `none`, it sends a public client request (`none` + PKCE) on the code exchange and on refreshes.

### Cited Findings
- Run 1, AS advertised `none` and `private_key_jwt`: "ChatGPT presented `private_key_jwt` on the code exchange and on all four refreshes", all five assertions verified against its JWKS. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- Run 2, AS advertised only `none`: ChatGPT presented `none` on the code exchange and both refreshes, although its document still names `private_key_jwt` as preferred. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- Run C, AS advertised only `EdDSA` as signing alg: ChatGPT still sent `private_key_jwt` as RS256 assertions on the code exchange and three refreshes; limiting algorithms did not change behaviour. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- Assertion `aud` is the token endpoint URL as a string, not the issuer; credentials travel in the form body, no `Authorization` header. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- The same issue notes a field report that logged `none` while the server bound ChatGPT to `private_key_jwt`, with the advertised metadata at that time unverified. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- After django-oauth-toolkit was patched to register ChatGPT as public, the token request returned 200; reporter: "No `client_assertion` is involved: ChatGPT authenticates as the public client it was registered as." Issue opened 2026-09-20, fixed via PR #1858 on 2026-10-02 (commit "feat(cimd): support private_key_jwt clients"). [django-oauth-toolkit #1857](https://github.com/django-oauth/django-oauth-toolkit/issues/1857)
- OpenAI docs as quoted in that issue: "ChatGPT selects a method from the intersection of those sets." Quoted in HarperFast #244: an AS "should accept any method in the intersection" and "must reject methods outside the intersection". [django-oauth-toolkit #1857](https://github.com/django-oauth/django-oauth-toolkit/issues/1857); [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- Obot: ChatGPT sent a `private_key_jwt` assertion (Obot advertised it) and was denied with "client_assertion is invalid: token has invalid claims: token has invalid audience", because Obot advertised `/oauth/token/{mcp_id}` but validated against `/oauth/token`. Opened 2026-10-05, fixed by PR #8138, closed 2026-10-07. This confirms `aud` follows the advertised token endpoint. [obot #8135](https://github.com/obot-platform/obot/issues/8135)
- Draft SEP-3149 (co-authored by OpenAI) as summarised: client lists `private_key_jwt` and `none`, AS supports only `none`, result is `none`; an AS must not reject a client only because its preferred method is unsupported; empty intersection is rejected. [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)

### Inferences
- An AS that advertises only `none` in `token_endpoint_auth_methods_supported` and accepts ChatGPT's document as public should get plain `client_id` + `code_verifier` on code exchange and `client_id` + `refresh_token` on refresh. This rests mainly on one well documented report (HarperFast Run 2) plus the django report.
- Advertising `private_key_jwt` without implementing it (Casdoor) is the worst case: ChatGPT will send assertions the AS cannot verify.

### Gaps
- I did not fetch the OpenAI Apps SDK auth page directly; its wording comes from quotes inside GitHub issues.
- No raw HTTP capture of a `none` token request body was found, only the reporters' descriptions.

## What failures did implementers hit, and what did they change?

### Takeaway
The common failure is the AS refusing the CIMD document at authorization time because `token_endpoint_auth_method` is `private_key_jwt`; fixes are either reading `token_endpoint_auth_methods_supported` and accepting `none`, or implementing RFC 7523 assertion verification against `https://chatgpt.com/oauth/jwks.json`.

### Cited Findings
- HarperFast plugin error: "token_endpoint_auth_method 'private_key_jwt' is not supported for interactive CIMD clients; use 'none'". [HarperFast/oauth #244](https://github.com/HarperFast/oauth/issues/244)
- agent-fleet `loadCIMD` refused any document where `doc.AuthMethod != "none"`; AS showed a 400 "the connection request was not accepted". Opened and closed 2026-10-21 via PR #2469. [k-k1/agent-fleet #2457](https://github.com/k-k1/agent-fleet/issues/2457)
- hennery PR #316 (2026-11-05) accepts CIMD clients listing `none` alongside `private_key_jwt`; test failed with `invalid_client_metadata` before the fix; author states "Not verified live: ChatGPT completing the token exchange." [hennery PR #316](https://github.com/marcinwadon/hennery/pull/316)
- Casdoor advertised `private_key_jwt` in discovery without implementing it, breaking ChatGPT connectors. [casdoor #5957](https://github.com/casdoor/casdoor/issues/5957)
- Auth0 community thread: Auth0 ignores the document's `token_endpoint_auth_methods_supported`, so ChatGPT's document appears incompatible. [Auth0 community](https://community.auth0.com/t/auth0-cimd-registration-appears-incompatible-with-the-current-chatgpt-client-id-metadata-document/203817)
- Other projects that added `private_key_jwt` for ChatGPT CIMD: [go-idento v0.8.0](https://github.com/terglos/go-idento/releases/tag/v0.8.0), [mctl-api PR #699](https://github.com/mctlhq/mctl-api/pull/699), [Altinity #118](https://github.com/Altinity/altinity-mcp/issues/118), [Engram #1633](https://github.com/engram-app/Engram/issues/1633), [better-auth #10660](https://github.com/better-auth/better-auth/issues/10660), [bifrost PR #9549](https://github.com/maximhq/bifrost/pull/9549) (search snippets only, not opened).

### Inferences
- An AS that accepts the document as public must also not advertise `private_key_jwt` anywhere in its own metadata, or ChatGPT will choose it.

### Gaps
- No report found of "client must be a public client" or `unsupported client_assertion_type` errors specifically.
- Several listed projects were seen only in search snippets.
