# Dockers

Local development only. Docker is never used in production.

- The gateway API runs on the host through `scripts/app-manager.sh`.
- The admin UI (`ui/`) runs in the `ui` container from `docker-compose.yml`: PHP 8.4 with `pdo_mysql`, host network, port 3011 (`UI_PORT`). `scripts/app-manager.sh start ui` starts it.
- UI tests and tools run in the same image: `docker compose -f Dockers/docker-compose.yml run --rm ui vendor/bin/phpunit` (also `phpstan analyse`, `rector`, `deptrac`).

The database is the shared devdb MariaDB from `~/projects/system/Dockers` (`127.0.0.1:3306`). Start it there before `scripts/app-manager.sh start`. Databases `mcp_gateway` and `mcp_gateway_test` with user `mcp_gateway` live on it.
