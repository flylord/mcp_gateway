# Deployment

Production runs the API as a pm2 process on the server; Docker is not used there. Only Human runs the deploy script.

## Script

`scripts/deploy.py`, modelled on `~/projects/project_manager/scripts/deploy.py`.

- `python3 scripts/deploy.py`: dry run. Builds locally, runs rsync with `--dry-run`, prints the remote commands without running them.
- `python3 scripts/deploy.py --go`: real deploy.
- `--env <file>`: env file with the host, default `scripts/.env` (gitignored). Template `scripts/.env.example`.
- Env keys: `REMOTE_USER`, `REMOTE_HOST`, `REMOTE_PATH` (required), `REMOTE_PASS` (optional, used through `sshpass -e`). Parsed by `parse_env()`, no `python-dotenv` needed.

## Steps

1. `[BUILD]`: `pnpm build` in `app/`.
2. `[SYNC]`: `REMOTE_PATH` mirrors `app/`. `api/dist/` and `packages/shared/src/` are synced with `--delete`, excluding `.env`. Single files: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `ecosystem.config.cjs`, `api/package.json`, `packages/shared/package.json`. Server side `api/.env` is never sent or overwritten.
3. `[POST DEPLOY]`: load nvm if present, `pnpm install --prod --frozen-lockfile` in `REMOTE_PATH`, `NODE_ENV=production pnpm run migration:prod` in `api/`, then `pm2 startOrReload ecosystem.config.cjs --update-env` and `pm2 save`.

`migration:prod` (`app/api/package.json`) runs the compiled `dist/database/run-migrations.js` with `--env-file-if-exists=.env`, since `migration:run` needs `tsc`, which a prod install lacks.

## pm2

`app/ecosystem.config.cjs`: app `mcp-gateway`, cwd `api/`, script `dist/main.js`, `node_args` `--env-file-if-exists=.env`, one fork instance, `NODE_ENV=production`, restart above 300M.

## Server prerequisites (not verified, outside the repo)

Node, pnpm and pm2 on the server; `api/.env` created by hand; upstreams added in the admin app after migrations; MyVesta proxy template for the subdomain.

## Admin app

`scripts/deploy.py` deploys only `app/`. The admin app in `ui/` is not part of it; see [modules/admin-ui.md](modules/admin-ui.md).
