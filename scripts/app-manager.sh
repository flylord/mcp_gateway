#!/bin/bash

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_ROOT="$PROJECT_ROOT/app/gateway"
API_DIR="$APP_ROOT/api"
API_ENV="$API_DIR/.env"
UI_DIR="$PROJECT_ROOT/app/ui"
PID_DIR="$PROJECT_ROOT/.pids"
LOG_DIR="$PROJECT_ROOT/.logs"

env_value() {
    local value
    value=$(grep -E "^$1=" "$API_ENV" 2>/dev/null | tail -1 | cut -d= -f2-)
    echo "${value:-$2}"
}

API_PORT="$(env_value PORT 3010)"
DB_URL="$(env_value DATABASE_URL mysql://127.0.0.1:3306/)"
DB_HOST="$(echo "$DB_URL" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/]+).*#\2#')"
DB_PORT="$(echo "$DB_URL" | sed -nE 's#^[a-z]+://([^@/]*@)?[^:/]+:([0-9]+).*#\2#p')"
DB_PORT="${DB_PORT:-3306}"
UI_PORT="$(grep -E "^WEB_PORT=" "$PROJECT_ROOT/Dockers/.env" 2>/dev/null | cut -d= -f2)"
UI_PORT="${UI_PORT:-11520}"

if [ -t 1 ]; then
    GREEN='\033[0;32m'
    RED='\033[0;31m'
    YELLOW='\033[0;33m'
    BLUE='\033[0;34m'
    NC='\033[0m'
else
    GREEN=''
    RED=''
    YELLOW=''
    BLUE=''
    NC=''
fi

print_header() { echo ""; echo -e "${BLUE}=== $1 ===${NC}"; }
print_ok() { echo -e "  ${GREEN}[OK]${NC} $1"; }
print_fail() { echo -e "  ${RED}[FAIL]${NC} $1"; }
print_warn() { echo -e "  ${YELLOW}[WARN]${NC} $1"; }

PID_FILE="$PID_DIR/api.pid"
LOG_FILE="$LOG_DIR/api.log"

get_saved_pid() { [ -f "${1:-$PID_FILE}" ] && cat "${1:-$PID_FILE}" || true; }

is_process_running() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }

is_port_in_use() { ss -tln | awk '{print $4}' | grep -q ":$1\$"; }

get_port_pid() { ss -tlnp | grep ":$1 " | grep -oP 'pid=\K[0-9]+' | head -1; }

get_pgid() { ps -o pgid= -p "$1" 2>/dev/null | tr -d ' '; }

kill_group() {
    local pid="$1"
    local pgid own_pgid
    pgid=$(get_pgid "$pid")
    own_pgid=$(get_pgid $$)

    if [ -z "$pgid" ] || [ "$pgid" = "0" ] || [ "$pgid" = "1" ] || [ "$pgid" = "$own_pgid" ]; then
        kill -TERM "$pid" 2>/dev/null || true
        sleep 1
        kill -KILL "$pid" 2>/dev/null || true
        return 0
    fi

    kill -TERM -- "-$pgid" 2>/dev/null || true
    local waited=0
    while [ $waited -lt 10 ] && kill -0 -- "-$pgid" 2>/dev/null; do
        sleep 0.3
        waited=$((waited + 1))
    done
    kill -KILL -- "-$pgid" 2>/dev/null || true
}

db_is_reachable() { (exec 3<>"/dev/tcp/$DB_HOST/$DB_PORT") 2>/dev/null; }

check_db() {
    if db_is_reachable; then
        print_ok "devdb MariaDB: reachable ($DB_HOST:$DB_PORT)"
    else
        print_fail "devdb MariaDB: not reachable ($DB_HOST:$DB_PORT), start it from ~/projects/system/Dockers"
        return 1
    fi
}

wait_for_health() {
    local retries=0
    while [ $retries -lt 60 ]; do
        if curl -sf "http://localhost:$API_PORT/health" > /dev/null 2>&1; then
            return 0
        fi
        is_process_running "$(get_saved_pid)" || return 1
        retries=$((retries + 1))
        sleep 1
    done
    return 1
}

start_api() {
    print_header "Start api"

    if [ ! -f "$API_ENV" ]; then
        print_fail "app/gateway/api/.env not found, copy app/gateway/api/.env.example to app/gateway/api/.env"
        return 1
    fi

    check_db || return 1

    local saved_pid
    saved_pid=$(get_saved_pid)
    if is_process_running "$saved_pid"; then
        print_warn "api: already running (PID: $saved_pid, port: $API_PORT)"
        return 0
    fi

    if is_port_in_use "$API_PORT"; then
        print_fail "api: port $API_PORT already in use (PID: $(get_port_pid "$API_PORT"))"
        return 1
    fi

    mkdir -p "$PID_DIR" "$LOG_DIR"
    rm -f "$PID_FILE"

    (cd "$API_DIR" && setsid bash -c "echo \$\$ > '$PID_FILE'; source ~/.nvm/nvm.sh && cd '$APP_ROOT' && nvm use > /dev/null && cd '$API_DIR' && PORT=$API_PORT NODE_ENV=\${NODE_ENV:-development} exec pnpm run start:dev" \
        > "$LOG_FILE" 2>&1 < /dev/null &)

    sleep 1

    if wait_for_health; then
        print_ok "api: started (PID: $(get_saved_pid), port: $API_PORT, log: $LOG_FILE)"
    else
        print_fail "api: failed to start (check $LOG_FILE)"
        stop_api_quiet
        return 1
    fi
}

stop_api_quiet() {
    local stopped=false saved_pid port_pid
    saved_pid=$(get_saved_pid)
    if is_process_running "$saved_pid"; then
        kill_group "$saved_pid"
        stopped=true
    fi
    if is_port_in_use "$API_PORT"; then
        port_pid=$(get_port_pid "$API_PORT")
        if [ -n "$port_pid" ]; then
            kill_group "$port_pid"
            stopped=true
        fi
    fi
    rm -f "$PID_FILE"
    [ "$stopped" = true ]
}

stop_api() {
    print_header "Stop api"
    if stop_api_quiet; then
        print_ok "api: stopped (port: $API_PORT)"
    else
        print_warn "api: not running"
    fi
}

status_api() {
    print_header "Status"
    check_db || true
    local saved_pid
    saved_pid=$(get_saved_pid)
    if is_process_running "$saved_pid"; then
        print_ok "api: running (PID: $saved_pid, port: $API_PORT)"
    elif is_port_in_use "$API_PORT"; then
        print_ok "api: running (PID: $(get_port_pid "$API_PORT"), port: $API_PORT) [external]"
    else
        print_warn "api: not running (port: $API_PORT)"
    fi
    echo "  API:     http://localhost:$API_PORT"
    echo "  Health:  http://localhost:$API_PORT/health"
}

COMPOSE=(docker compose -f "$PROJECT_ROOT/Dockers/docker-compose.yml")

ui_running() { [ -n "$("${COMPOSE[@]}" ps -q --status running symfony 2>/dev/null)" ]; }

start_ui() {
    print_header "Start ui"

    if ui_running; then
        print_warn "ui: already running (port: $UI_PORT)"
        return 0
    fi
    if is_port_in_use "$UI_PORT"; then
        print_fail "ui: port $UI_PORT already in use (PID: $(get_port_pid "$UI_PORT"))"
        return 1
    fi

    "${COMPOSE[@]}" up -d --build symfony > /dev/null 2>&1 || {
        print_fail "ui: docker compose up failed"
        return 1
    }
    if [ ! -d "$UI_DIR/vendor" ]; then
        "${COMPOSE[@]}" exec -T symfony composer install --no-interaction > /dev/null 2>&1
    fi
    if [ ! -x "$UI_DIR/bin/tailwind" ]; then
        print_fail "ui: bin/tailwind missing, see app/ui/README.md"
        return 1
    fi
    "${COMPOSE[@]}" exec -T symfony bin/tailwind -i assets/app.css -o public/build/app.css > /dev/null 2>&1
    "${COMPOSE[@]}" exec -d symfony bin/tailwind -i assets/app.css -o public/build/app.css --watch=always

    local retries=0
    while [ $retries -lt 40 ]; do
        if curl -s -o /dev/null "http://127.0.0.1:$UI_PORT/login"; then
            print_ok "ui: started in Docker, PHP 8.4 (port: $UI_PORT, logs: ${COMPOSE[*]} logs symfony)"
            return 0
        fi
        retries=$((retries + 1))
        sleep 0.5
    done
    print_fail "ui: failed to start (check: ${COMPOSE[*]} logs symfony)"
    return 1
}

stop_ui() {
    print_header "Stop ui"
    if ui_running; then
        "${COMPOSE[@]}" stop symfony > /dev/null 2>&1
        print_ok "ui: stopped (port: $UI_PORT)"
    else
        print_warn "ui: not running"
    fi
}

status_ui() {
    if ui_running; then
        print_ok "ui: running in Docker (port: $UI_PORT)"
    else
        print_warn "ui: not running (port: $UI_PORT)"
    fi
    echo "  UI:      http://localhost:$UI_PORT"
}

migrate_db() {
    local key=DATABASE_URL url
    if [ "$1" = test ]; then key=DATABASE_TEST_URL; fi
    url="$(env_value "$key" "")"
    if [ -z "$url" ]; then print_fail "$key is not set in $API_ENV"; exit 1; fi
    if ! ui_running; then print_fail "ui is not running; start it with: $(basename "$0") start ui"; exit 1; fi
    url="$(echo "$url" | sed -E 's#@(127\.0\.0\.1|localhost):#@devdb:#')"
    "${COMPOSE[@]}" exec -T -e DATABASE_URL="$url" symfony php bin/console doctrine:migrations:migrate --no-interaction --allow-no-migration
}

show_usage() {
    echo "Usage: $(basename "$0") {start|stop|restart|status} [api|ui|all]"
    echo "       $(basename "$0") migrate [dev|test]"
    echo ""
    echo "  api      NestJS gateway (port $API_PORT, from app/gateway/api/.env)"
    echo "  ui       Symfony admin UI in Docker, PHP 8.4 (port $UI_PORT, WEB_PORT in Dockers/.env)"
    echo "  all      Both (default); the database is the shared devdb"
}

COMMAND="${1:-}"
TARGET="${2:-all}"

if [ "$COMMAND" = migrate ]; then
    case "${2:-dev}" in
        dev|test) migrate_db "${2:-dev}"; exit 0 ;;
        *) echo "Unknown database: $2"; show_usage; exit 1 ;;
    esac
fi

case "$TARGET" in
    api|ui|all) ;;
    *) echo "Unknown target: $TARGET"; show_usage; exit 1 ;;
esac

want() { [ "$TARGET" = all ] || [ "$TARGET" = "$1" ]; }

case "$COMMAND" in
    start) if want api; then start_api; fi; if want ui; then start_ui; fi ;;
    stop) if want ui; then stop_ui; fi; if want api; then stop_api; fi ;;
    restart)
        if want ui; then stop_ui; fi; if want api; then stop_api; fi
        sleep 1
        if want api; then start_api; fi; if want ui; then start_ui; fi ;;
    status) status_api; if [ "$TARGET" != api ]; then status_ui; fi ;;
    -h|--help|help|"") show_usage ;;
    *) echo "Unknown command: $COMMAND"; show_usage; exit 1 ;;
esac
