# Testing and checks

Run from `app/`:

- `pnpm build`: `tsc -p tsconfig.build.json` in `api`
- `pnpm typecheck`: `tsc --noEmit` in every package
- `pnpm lint`: `tsc` with `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride`
- `pnpm test`: in `api`, unit specs (`src/**/*.spec.ts`, `test/jest-unit.config.js`) then e2e specs (`test/*.e2e-spec.ts`, `test/jest-e2e.config.js`)

- `pnpm --filter @mcp-gateway/api migration:run`: build and apply pending migrations

Existing tests: `app/api/src/health/health.controller.spec.ts`, `app/api/src/database/database-env.spec.ts`, `app/api/src/config/*.spec.ts`, `app/api/test/health.e2e-spec.ts`, `app/api/test/migrations.e2e-spec.ts` (skipped unless `DATABASE_TEST_NAME` is set; needs the devdb running).
