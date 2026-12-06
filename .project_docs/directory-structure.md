# Directory structure

- `app/`: pnpm workspace root (`pnpm-workspace.yaml`, `tsconfig.base.json`)
- `app/api/`: NestJS API, `src/` code, `test/` Jest configs and e2e specs
- `app/api/src/config/`: env and `upstreams.yaml` loading and validation
- `app/api/src/database/`: data source, migrations, migration runner
- `app/packages/shared/`: shared types, consumed as TypeScript source (`@mcp-gateway/shared`)
- `Dockers/`, `docs/`, `research_notes/`, `scripts/`: placeholders, empty for now
