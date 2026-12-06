# MCP Gateway documentation

An MCP gateway that will let ChatGPT custom connectors (OAuth) reach Human's own MCP servers (bearer or HTTP Basic). The agreed design lives in the root `CLAUDE.md` and in the research notes of PM project 39. This folder documents only what exists in code.

Current state: skeleton only. One NestJS API with a health endpoint and an empty shared package.

## Pages

- [architecture.md](architecture.md): runtime components and the single route
- [tech-stack.md](tech-stack.md): versions from the manifests
- [directory-structure.md](directory-structure.md): workspace layout
- [testing.md](testing.md): build, lint and test commands

## Not yet implemented

OAuth server, MCP proxy, users, database, config loading, CLI, deploy script. Do not document them here until code exists.

Last verified: initial skeleton commit.
