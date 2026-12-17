# Directory structure

- `app/`: pnpm workspace root (`pnpm-workspace.yaml`, `tsconfig.base.json`)
- `app/api/`: NestJS API, `src/` code, `test/` Jest configs and e2e specs
- `app/api/test/fake-mcp/`: fake MCP upstream for integration tests
- `app/api/src/config/`: env loading and validation, `UpstreamStore` and `upstreams` row parsing
- `app/api/src/auth/`: password hashing (argon2id), TOTP, `LoginService`
- `app/api/src/login/`: login page controller, HTML, CSRF, password change tickets
- `app/api/src/tokens/`: My tokens page, web sessions, per user credential writes
- `app/api/src/oauth/`: discovery, CIMD, authorize, grants, authorization codes, token endpoint, JWT, refresh tokens
- `app/api/test/support/`: `testConfig()` and `describeDb` for e2e specs
- `app/api/src/rest/`: tool registry and MCP server for `type: rest` upstreams
- `app/api/src/crypto/`: AES-256-GCM secret box
- `app/api/src/cli/`: admin CLI
- `app/api/src/database/`: data source, migrations, migration runner
- `app/packages/shared/`: shared types, consumed as TypeScript source (`@mcp-gateway/shared`)
- `scripts/app-manager.sh`: local start, stop, restart, status of the API on the host and of the admin app in Docker (`start ui`) (PID in `.pids/`, log in `.logs/api.log`)
- `ui/`: Symfony admin app (upstreams, users, access), see [modules/admin-ui.md](modules/admin-ui.md)
- `Dockers/`: `docker-compose.yml` with the `ui` service only (PHP 8.4); no database container, the database is the shared devdb
- `docs/`, `research_notes/`: placeholders, empty for now
