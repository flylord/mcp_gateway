# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Skeleton in progress. Commands:
- `scripts/app-manager.sh start|stop|restart|status`: run the API on the host (port from `app/gateway/api/.env`, default 3010). Needs the shared devdb running.
- In `app/gateway/`: `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`.
- Details in `.project_docs/`.

## Project management

- Tasks and research notes live in project 39 on the project manager: https://pm.mybench.net/#/projects/39 (reachable through the `project-manager` MCP server).
- Project knowledge for the PM assistant is uploaded there with `upsert_project_document`, following `get_project_docs_guide`.

## Task workflow

Applies to every new feature and every larger bug fix:

1. Claude proposes the plan; Human approves it.
2. After approval, Claude creates a task in the PM project and assigns it to the user who owns the `project-manager` MCP connection.
3. When work starts, Claude moves the task to In Progress.
4. When work is finished and verified, Claude moves the task to In Review.
5. Claude uploads the updated project knowledge to PM.
6. Claude commits.

**Git**: Claude MUST commit after every finished task, on the current branch, once the task's verification run passes. One commit per task. Claude never pushes unless Human explicitly says so.

**Docs are always part of the task**: every task that changes code updates `.project_docs/` and the PM project knowledge in the same task, before the commit. Claude never reports a task as done with either one left for later. Not being able to read a PM document is no reason to skip it: Claude rewrites the whole document from the real code and uploads it.

**PM knowledge**: after every change, Claude checks whether it alters a screen, flow, entity, integration or configuration described in the PM project knowledge. If it does, the task is not finished until the matching PM documents are rewritten from the real code and uploaded with `upsert_project_document`, following `get_project_docs_guide`. A new screen or flow gets a new document and a line in `overview.md`. Claude says which PM documents changed.

## Purpose

An MCP gateway that lets ChatGPT custom connectors (OAuth only) reach Human's own MCP servers (bearer token or HTTP Basic only). Phase 2 adds REST APIs exposed as MCP tools.

## Agreed design

**Stack and hosting**
- Directory structure and tooling follow `~/projects/b2b`: `Dockers/`, `scripts/app-manager.sh`, `docs/`, `research_notes/`, and code in `app/`, which holds exactly two apps: `app/gateway/` (pnpm workspace) and `app/ui/` (Symfony admin). Nothing else lives in `app/`, and no app lives outside it. The gateway workspace has a NestJS API in `app/gateway/api`, shared code in `app/gateway/packages/*`, TypeORM migrations, Jest tests, CLI scripts as pnpm commands, pm2 config in `app/gateway/ecosystem.config.cjs`.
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
- Multiple users; only admins (`users.is_admin`) create them, in the admin web app in `app/ui/` (Symfony). Every user signs in to that app; the only difference is that plain users get no Users section and cannot create or manage users. The admin app's console creates admins (`bin/console app:admin:create`); the gateway CLI creates plain users only.
- Login: username (an email address), password, TOTP. Lockout after 5 failed attempts.
- Every user owns their own upstreams (`upstreams.owner_id`) and uses only those; there are no grants. Upstream names are unique across all users.
- Rate limit: 60 tool calls per minute per user.

**Upstream credentials**
- Each upstream has one credential, entered by its owner in the admin web app, and sent as `bearer`, `basic` or an API key header.
- Upstream list in the MariaDB table `upstreams`, managed in the admin web app. Secrets encrypted in that table with a key from `.env`.
- A missing credential returns a tool error telling the owner to enter it in the admin app.
- Authorization stays in the upstream: where a token's scope decides the allowed tools, the owner's token is sent and the gateway does not filter.

**Persistence and logging**
- MariaDB for users, OAuth state and encrypted tokens.
- Audit log per tool call: user, upstream, tool, time, status, duration. Never arguments, responses or tokens.
- Connection log per MCP request (`connection_log`, 30 days) stores the request headers and body for the Logs page, with `Authorization`, `Cookie` and `Proxy-Authorization` redacted. Never responses or tokens.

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
