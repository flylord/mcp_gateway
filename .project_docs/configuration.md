# Configuration

`app/api/.env` (gitignored), template in `app/api/.env.example`. Loaded by `start:dev` and `migration:run` via `node --env-file-if-exists=.env`, and by Jest via `app/api/test/setup/load-env.ts`.

- `PORT`: HTTP port, default 3000 (`src/main.ts`).
- `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD`: required by `loadDatabaseEnv()`.
- `DATABASE_TEST_NAME`: optional; when set, `test/migrations.e2e-spec.ts` runs against that database (it reverts and reapplies all migrations there).

Not yet implemented: `upstreams.yaml`, issuer, encryption and signing keys.
