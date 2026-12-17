# Docker Environment - symfony

## Project Isolation

This setup uses project name `mcp-gateway` to avoid conflicts with other Docker Compose projects.

- **Project name**: `mcp-gateway` (set in docker-compose.yml)
- **Internal network**: `mcp-gateway_internal` (explicit name for isolation)

You can run multiple projects simultaneously without interference. No need for `-p` flag in commands since the project name is in the file.

## Configuration

- **Project Type**: symfony
- **PHP Version**: 8.4
- **Database**: mariadb
- **Caching**: none
- **Xdebug**: Enabled
- **Solr**: Disabled
- **Mailer**: Disabled

## Services

### Web Server
- URL: http://localhost:11520
- PHP Version: 8.4

### Database (shared `devdb` on `sharednet`)
- Host: devdb:3306 (from the host: localhost:3306)
- Database: mcp_gateway (tests: mcp_gateway_test)
- User: mcp_gateway, password in `app/ui/.env.local`
- The schema belongs to the gateway migrations in `app/gateway/api`.

### PHPMyAdmin (shared)
- URL: http://localhost:2000

### Standalone database
The local `db` and `phpmyadmin` services are in the `standalone` profile and do not start by default.
Set `DB_HOST=db` in `.env`, point `app/ui/.env.local` at `db:3306`, then run `docker compose --profile standalone up -d`.
The local database is on localhost:31520 and phpMyAdmin on http://localhost:11521.

The gateway API runs on the host through `scripts/app-manager.sh`; Docker is never used in production.

## Xdebug Configuration

Xdebug is enabled and configured for remote debugging.

### PHPStorm/IntelliJ Setup
1. Go to Settings → PHP → Debug
2. Set Xdebug port to 9003
3. Enable "Can accept external connections"
4. Create a server configuration:
   - Name: Docker
   - Host: localhost
   - Port: 11520
   - Debugger: Xdebug
   - Use path mappings: Map app/ui/ to /var/www/html

### VS Code Setup
Add to .vscode/launch.json:
```json
{
    "version": "0.2.0",
    "configurations": [
        {
            "name": "Listen for Xdebug",
            "type": "php",
            "request": "launch",
            "port": 9003,
            "pathMappings": {
                "/var/www/html": "${workspaceFolder}/app/ui"
            }
        }
    ]
}
```

## Commands

Run from the project root.

### Start the admin app (builds the image, Composer, Tailwind)
```bash
scripts/app-manager.sh start ui
```

### Stop Services
```bash
docker compose -f Dockers/docker-compose.yml down
```

### View Logs
```bash
docker compose -f Dockers/docker-compose.yml logs -f symfony
```

### Run a Command in the App
```bash
docker compose -f Dockers/docker-compose.yml exec symfony <cmd>
```
Examples: `bin/console app:admin:create <username>`, `vendor/bin/phpunit`, `vendor/bin/phpstan analyse`, `vendor/bin/rector --dry-run`, `vendor/bin/deptrac analyse`.

### Access Container Shell
```bash
docker compose -f Dockers/docker-compose.yml exec symfony bash
```
