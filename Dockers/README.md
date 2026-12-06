# Dockers

This project runs no containers of its own. The API runs on the host through `scripts/app-manager.sh`.

The database is the shared devdb MariaDB from `~/projects/system/Dockers` (`127.0.0.1:3306`). Start it there before `scripts/app-manager.sh start`. Databases `mcp_gateway` and `mcp_gateway_test` with user `mcp_gateway` live on it.

Docker is never used in production.
