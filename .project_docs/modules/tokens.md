# My tokens page

## Responsibility
Web page where a signed in user enters, replaces and deletes personal upstream credentials for `per_user` upstreams. A saved credential is never shown again. Reached by a standalone login (`GET /login` without `request`).

## Key files
- `app/gateway/api/src/tokens/tokens.controller.ts`: `GET /tokens`, `POST /tokens/logout`, `POST /tokens/:name`
- `app/gateway/api/src/tokens/tokens-page.ts`: `tokensPage()` HTML, reuses `layout()` from `login/login-page.ts`
- `app/gateway/api/src/tokens/web-sessions.ts`: `WebSessions` (in memory, 8 hour absolute TTL), `sessionCookie()`, cookie `gw_session`
- `app/gateway/api/src/tokens/user-credentials.ts`: `UserCredentials` (`grantedUpstreams`, `statuses`, `save`, `delete`, `isActiveUser`), writes with `sealCredential()`
- Providers registered in `app/gateway/api/src/login/login.provider.ts`

## Session
- A successful standalone login (or password change after it) creates a session and redirects 302 to `/tokens`. OAuth logins (with `request`) create no session.
- Cookie: `gw_session=<id>; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800`, `Secure` when the issuer is https.
- Every request checks the session and that the user still exists and is not disabled; otherwise the session is dropped and the response is 302 to `/login`.
- Forms carry a CSRF token: `LoginCsrf.token(sessionId)`. A wrong token gives 403.
- `POST /tokens/logout` deletes the session (when the CSRF token matches), clears the cookie and redirects 303 to `/login`.

## Behavior
1. `GET /tokens` lists upstreams from the `upstreams` table with `auth.mode: per_user` that the user is granted in `user_upstreams`. Each shows `Not set` or `Saved, last changed <UTC time>`, a form to save or replace, and a delete button when saved.
2. `bearer` upstreams have one `token` field (labelled Token), `api_key` upstreams the same field labelled API key; `basic` upstreams have `basic_user` and `basic_password`, stored as `user:password` (a colon in the user gives 400).
3. `POST /tokens/:name` with `action=save`, `action=delete` or `action=check`. An upstream not offered to the user (not granted, shared, unknown) gives 404. Empty input gives 400 with the page re-rendered. Success redirects 303 to `/tokens`.
4. Check button (shown when a token is saved): `action=check` reads the credential through `UPSTREAM_AUTHORIZATION` and `checkUpstream()` (`app/gateway/api/src/tokens/upstream-check.ts`) sends one `initialize` POST with it in its credential header, timeout `UPSTREAM_TIMEOUT_MS`. A returned `Mcp-Session-Id` is ended with a DELETE. The page is re-rendered with 200 and `<name>: The token works.` or a reason (rejected on 401 or 403, other HTTP status, no `result` in the body, unreachable, timeout). No saved token gives 400.
5. Storage: `sealCredential()` from `app/gateway/api/src/crypto/credential-box.ts` (AES-256-GCM with `GATEWAY_ENCRYPTION_KEY`, AAD is user id plus upstream name), upsert into `user_credentials` with `key_version` `CREDENTIAL_KEY_VERSION` (1). Read by `DbUpstreamAuthorization` ([mcp-proxy.md](mcp-proxy.md)).

## Headers
Same as the login page, with CSP `form-action 'self'` added.

## Known limits
- Sessions are in memory and lost on restart.
- Check runs synchronously in the form request.

## Tests
`app/gateway/api/test/tokens.e2e-spec.ts`, `app/gateway/api/src/tokens/upstream-check.spec.ts`.
