# Tech stack

Taken from `app/package.json`, `app/api/package.json` and `app/.nvmrc`.

- Node 26.13.1, pnpm 12.18.0 workspace
- TypeScript 7.0.2, ESM (`"type": "module"`), `module: NodeNext`
- NestJS 12.5.0 (`common`, `core`, `platform-express`)
- Jest 30.5.2 with `@swc/jest`, supertest for HTTP tests
- No ESLint: typescript-eslint does not support TypeScript 7, so lint is a strict `tsc` pass
