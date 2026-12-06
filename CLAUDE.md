# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Skeleton only: pnpm workspace in `app/` with a NestJS API (`app/api`, ESM, `GET /health`) and `app/packages/shared`. Run from `app/`:

- `pnpm install`, then `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`
- `pnpm --filter @mcp-gateway/api start:dev` starts the API on `PORT` (default 3000)
- `pnpm --filter @mcp-gateway/api migration:run` applies TypeORM migrations; DB settings in `app/api/.env` (copy `.env.example`). Local DB `mcp_gateway` and test DB `mcp_gateway_test` on the shared devdb; the migration e2e test runs only when `DATABASE_TEST_NAME` is set.
- Admin CLI, run in `app/api` (needs `.env` and `upstreams.yaml`): `pnpm user:create <u>`, `user:reset-password <u>`, `user:reset-totp <u>`, `user:disable <u>`, `user:enable <u>`, `user:unlock <u>`, `user:list`, `user:grant <u> <upstream>`, `user:revoke <u> <upstream>`, `tokens:revoke-all [u]`.
- Lint is a strict `tsc` pass (unused code, implicit returns), since typescript-eslint does not support TypeScript 7.

## Project management

Tasks and research notes live in project 39 on the project manager: https://pm.mybench.net/#/projects/39 (reachable through the `project-manager` MCP server).

## Purpose

An MCP gateway that lets ChatGPT custom connectors (OAuth only) reach Human's own MCP servers (bearer token or HTTP Basic only). Phase 2 adds REST APIs exposed as MCP tools.

## Agreed design

**Stack and hosting**
- Directory structure and tooling follow `~/projects/b2b`: `Dockers/`, `scripts/app-manager.sh`, `docs/`, `research_notes/`, and code in `app/` as a pnpm workspace with a NestJS API in `app/api`, shared code in `app/packages/*`, TypeORM migrations, Jest tests, CLI scripts as pnpm commands, pm2 config in `app/ecosystem.config.cjs`.
- Database is MariaDB. Locally the shared devdb (`~/projects/system/Dockers`, `127.0.0.1:3306`), as `project_manager` uses it; this project's `Dockers/` runs no database. In production the MyVesta MariaDB, database created in the MyVesta panel.
- Docker is used only for local development, never in production.
- `scripts/deploy.py` follows `~/projects/project_manager/scripts/deploy.py`: dry run by default, `--go` deploys (build, rsync, migrations, pm2 reload). Human runs it; Claude never does.
- Production: a pm2 process behind MyVesta nginx, on its own subdomain with Let's Encrypt. A custom MyVesta proxy template is required, with response buffering off. Manual edits to a domain's nginx config are lost when MyVesta regenerates it.
- The gateway runs on the machine with most MCP servers. Local upstreams are reached over `localhost`, remote ones over HTTPS, restricted by nginx to the gateway's IP.

**Routing**
- One URL per upstream: `/mcp/<name>`. Each is a separate ChatGPT connector.
- The proxy is a transparent passthrough: POST, GET and DELETE, all MCP headers both ways, including `Mcp-Session-Id`. It never parses or filters tool lists.
- Upstreams speak Streamable HTTP only. No transport translation.

**OAuth (gateway is the authorization server)**
- Client registration via CIMD, allowing only ChatGPT's `client_id` on `chatgpt.com`. DCR is off; it is the fallback only if CIMD fails with ChatGPT.
- PKCE S256 required. The `resource` parameter becomes the token `aud`. Responses carry `iss` (RFC 9207), so ChatGPT uses its fixed redirect URI.
- Discovery: `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` on the domain root.
- Access token 1 hour, refresh token 30 days with rotation, manual revoke of all tokens.

**Users**
- Multiple users; only the admin creates them, via CLI. A web admin panel is a later step.
- Login: username, password, TOTP. Lockout after 5 failed attempts.
- Each user has an explicit list of allowed upstreams; default is none.
- Rate limit: 60 tool calls per minute per user.

**Upstream credentials**
- Per upstream, the credential is either shared or per user, and sent as `bearer` or `basic`.
- Upstream list in a YAML file. Shared secrets in `.env`. Per user secrets encrypted in MariaDB with a key from `.env`.
- Users enter their own upstream tokens on a gateway page after login. A missing token returns a tool error linking to that page.
- Authorization stays in the upstream: where a token's scope decides the allowed tools, the user's own token is sent and the gateway does not filter.

**Persistence and logging**
- MariaDB for users, OAuth state and encrypted tokens.
- Audit log per tool call: user, upstream, tool, time, status, duration. Never arguments, responses or tokens.

**Phase 2: REST adapter**
- Tools generated from an OpenAPI spec, limited to an allowlist of operations. APIs without a spec get a hand written YAML description.

## Known upstreams

| Name | Source | Auth | Notes |
|---|---|---|---|
| b2b | `~/projects/b2b/app/api/src/mcp/` | Bearer | Stateless; token decides allowed tools |
| ponude | `~/projects/ponude/app/api/src/mcp/` | Bearer | Stateless; `read` scope sees read only tools |
| project_manager | `~/projects/project_manager/app_nest/backend/src/mcp/` | Bearer | Uses `Mcp-Session-Id`, GET and POST |
| djia-builder | `~/projects/wordpress/djia-builder/wp-content/plugins/djia-builder/src/Ai/Mcp/` | HTTP Basic (WP application password) | POST only; rejects foreign `Origin` |

Upstreams on other machines without local source are not listed yet.

## Repository documentation

The technical reference for what exists in code is [.project_docs/README.md](.project_docs/README.md). Read the relevant page before changing code, validate it against source, and update it after meaningful changes.
