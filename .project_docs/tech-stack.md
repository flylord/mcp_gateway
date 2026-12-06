# Tech stack

Taken from `app/package.json`, `app/api/package.json` and `app/.nvmrc`.

- Node 26.13.1, pnpm 12.18.0 workspace
- TypeScript 7.0.2, ESM (`"type": "module"`), `module: NodeNext`
- NestJS 12.5.0 (`common`, `core`, `platform-express`)
- TypeORM 1.1.3, `@nestjs/typeorm` 12.0.3, `mysql2` 3.26.1; MariaDB 10.11 (shared devdb)
- `@node-rs/argon2` 2.2.2 for password hashing
- `@modelcontextprotocol/sdk` 1.32.2 for the MCP server of rest upstreams
- `yaml` 2.9.1 for `upstreams.yaml`
- Jest 30.5.2 with `@swc/jest`, supertest for HTTP tests
- No ESLint: typescript-eslint does not support TypeScript 7, so lint is a strict `tsc` pass
