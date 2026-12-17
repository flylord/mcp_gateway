# MCP Gateway admin

Symfony app for managing the gateway's MCP servers, users and access. It shares the gateway's MariaDB database and `GATEWAY_ENCRYPTION_KEY`; the gateway owns the schema, so run the gateway migrations first (`pnpm migration:run` in `app/gateway/api`).

## Setup

```
composer install
curl -sSL -o bin/tailwind https://github.com/tailwindlabs/tailwindcss/releases/latest/download/tailwindcss-linux-x64 && chmod +x bin/tailwind
bin/tailwind -i assets/app.css -o public/build/app.css --minify
```

`.env.local` (not committed):

```
DATABASE_URL=mysql://<user>:<password>@devdb:3306/mcp_gateway
GATEWAY_ENCRYPTION_KEY=<same value as app/gateway/api/.env>
GATEWAY_PUBLIC_URL=<gateway public origin, used for ChatGPT URLs>
```

Tests use `.env.test.local` with `DATABASE_URL` pointing at `mcp_gateway_test`.

The app runs in the `symfony` container on the shared `sharednet` network, so the database host is `devdb`.

## Run

From the repo root: `scripts/app-manager.sh start ui` (Apache in `Dockers/docker-compose.yml`, http://localhost:11520, Tailwind built and watched). Every PHP command runs in the container: `docker compose -f Dockers/docker-compose.yml exec symfony <command>`.

The first admin is created with `docker compose -f Dockers/docker-compose.yml exec symfony bin/console app:admin:create <email>`. It prints the temporary password, the TOTP URI and a QR code to scan.

## Test

```
docker compose -f Dockers/docker-compose.yml exec symfony vendor/bin/phpunit
docker compose -f Dockers/docker-compose.yml exec symfony vendor/bin/phpstan analyse
docker compose -f Dockers/docker-compose.yml exec symfony vendor/bin/rector --dry-run
docker compose -f Dockers/docker-compose.yml exec symfony vendor/bin/deptrac analyse
```
