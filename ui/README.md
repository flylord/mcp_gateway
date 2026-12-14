# MCP Gateway admin

Symfony app for managing the gateway's MCP servers, users and access. It shares the gateway's MariaDB database and `GATEWAY_ENCRYPTION_KEY`; the gateway owns the schema, so run the gateway migrations first (`pnpm migration:run` in `app/api`).

## Setup

```
composer install
curl -sSL -o bin/tailwind https://github.com/tailwindlabs/tailwindcss/releases/latest/download/tailwindcss-linux-x64 && chmod +x bin/tailwind
bin/tailwind -i assets/app.css -o public/build/app.css --minify
```

`.env.local` (not committed):

```
DATABASE_URL=mysql://<user>:<password>@127.0.0.1:3306/mcp_gateway
GATEWAY_ENCRYPTION_KEY=<same value as app/api/.env>
GATEWAY_PUBLIC_URL=<gateway public origin, used for ChatGPT URLs>
```

Tests use `.env.test.local` with `DATABASE_URL` pointing at `mcp_gateway_test`.

## Run

```
php -S 127.0.0.1:3011 -t public
```

The first admin is created with the gateway CLI: `pnpm user:create <username> --admin` in `app/api`.

## Test

```
vendor/bin/phpunit
```
