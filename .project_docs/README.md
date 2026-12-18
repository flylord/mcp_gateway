# MCP Gateway documentation

An MCP gateway that will let ChatGPT custom connectors (OAuth) reach Human's own MCP servers (bearer or HTTP Basic). The agreed design lives in the root `CLAUDE.md` and in the research notes of PM project 39. This folder documents only what exists in code.

Current state: skeleton. One NestJS API with a health endpoint, the TypeORM database layer with the initial schema migration, startup validation of `.env`, upstreams read per request from the `upstreams` table, the admin CLI for users, grants and token revocation, the local `scripts/app-manager.sh`, the deploy script with pm2 config, a fake MCP upstream for integration tests, OAuth discovery endpoints, the access token and grant check on `/mcp/<name>`, the transparent MCP proxy to the upstream with credential injection, error mapping and a per user tool call rate limit, the CIMD client metadata resolver for ChatGPT, the `/authorize` endpoint, the login page (password, TOTP, lockout, first login password change) with database backed grants and authorization codes, the My tokens page for per user upstream credentials with a Check button, a local MCP reply linking to that page when a credential is missing, the token endpoint with access JWTs and refresh token rotation, the `type: rest` upstream served by the gateway's own MCP server with a tool registry fed by OpenAPI and hand written YAML tool sources, `api_key` header auth, an empty shared package, and the Symfony admin app in `app/ui/` for upstreams, users and access.

## Pages

- [architecture.md](architecture.md): runtime components and the single route
- [tech-stack.md](tech-stack.md): versions from the manifests
- [directory-structure.md](directory-structure.md): workspace layout
- [testing.md](testing.md): build, lint and test commands
- [database.md](database.md): TypeORM setup, migrations, tables
- [configuration.md](configuration.md): environment variables and the `upstreams` table rules
- [modules/users-cli.md](modules/users-cli.md): admin CLI, password hashing, TOTP, secret encryption
- [modules/oauth-discovery.md](modules/oauth-discovery.md): OAuth metadata endpoints and the `WWW-Authenticate` challenge
- [modules/oauth-cimd.md](modules/oauth-cimd.md): CIMD client_id allowlist, metadata fetch, cache and `redirect_uri` check
- [modules/oauth-authorize.md](modules/oauth-authorize.md): `/authorize`, pending requests, grants, authorization codes
- [modules/login.md](modules/login.md): `/login` page, CSRF, lockout, password change
- [modules/activation.md](modules/activation.md): one time activation links, `/activate/<token>` page where users set password and TOTP
- [modules/tokens.md](modules/tokens.md): My tokens page, web session, per user credential storage
- [modules/oauth-token.md](modules/oauth-token.md): `/token`, access JWT, refresh rotation, access token verifier
- [modules/mcp-access.md](modules/mcp-access.md): token, audience and grant check on `/mcp/<name>`
- [modules/mcp-proxy.md](modules/mcp-proxy.md): passthrough of POST, GET and DELETE to the upstream
- [modules/rest-mcp.md](modules/rest-mcp.md): `type: rest` upstreams served by the gateway's own MCP server, tool registry
- [modules/admin-ui.md](modules/admin-ui.md): Symfony admin app in `app/ui/`: upstreams, users, access, token revocation

## Not yet implemented

TypeORM entities. Do not document them here until code exists.

Last verified: upstreams table and admin app.
