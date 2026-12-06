# MCP Gateway documentation

An MCP gateway that will let ChatGPT custom connectors (OAuth) reach Human's own MCP servers (bearer or HTTP Basic). The agreed design lives in the root `CLAUDE.md` and in the research notes of PM project 39. This folder documents only what exists in code.

Current state: skeleton. One NestJS API with a health endpoint, the TypeORM database layer with the initial schema migration, startup validation of `.env` and `upstreams.yaml`, and an empty shared package.

## Pages

- [architecture.md](architecture.md): runtime components and the single route
- [tech-stack.md](tech-stack.md): versions from the manifests
- [directory-structure.md](directory-structure.md): workspace layout
- [testing.md](testing.md): build, lint and test commands
- [database.md](database.md): TypeORM setup, migrations, tables
- [configuration.md](configuration.md): environment variables and `upstreams.yaml` schema

## Not yet implemented

OAuth server, MCP proxy, user logic and entities, CLI, deploy script. Do not document them here until code exists.

Last verified: config loading commit (PM task 489).
