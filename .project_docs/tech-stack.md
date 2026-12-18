# Tech stack

Taken from `app/gateway/package.json`, `app/gateway/api/package.json` and `app/gateway/.nvmrc`.

- Node 26.13.1, pnpm 12.18.0 workspace
- TypeScript 7.0.2, ESM (`"type": "module"`), `module: NodeNext`
- NestJS 12.5.0 (`common`, `core`, `platform-express`)
- TypeORM 1.1.3, `@nestjs/typeorm` 12.0.3, `mysql2` 3.26.1; MariaDB 10.11 (shared devdb)
- `@node-rs/argon2` 2.2.2 for password hashing
- `@modelcontextprotocol/sdk` 1.32.2 for the MCP server of rest upstreams
- `yaml` 2.9.1 for YAML OpenAPI specs
- Jest 30.5.2 with `@swc/jest`, supertest for HTTP tests
- Admin app `app/ui/` (from `app/ui/composer.json`): PHP 8.4 or newer, Symfony 8.2 (framework, Twig, Monolog bundle 4.1), Doctrine DBAL 4.6, Tailwind CSS standalone binary; dev: PHPUnit 13.5, PHPStan 2.4 with `phpstan-symfony`, Rector 2.9, Deptrac 4.7
- No ESLint: typescript-eslint does not support TypeScript 7, so lint is a strict `tsc` pass
