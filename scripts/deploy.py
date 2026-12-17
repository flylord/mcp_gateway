#!/usr/bin/env python3
"""
MCP Gateway deploy script: the gateway to REMOTE_GATEWAY_PATH, the admin UI to REMOTE_UI_PATH.

Usage:
  python3 scripts/deploy.py --env <env-file>          # dry-run
  python3 scripts/deploy.py --env <env-file> --go     # deploy
"""

import argparse
import os
import shlex
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
APP_DIR = os.path.join(PROJECT_ROOT, "app")
UI_DIR = os.path.join(PROJECT_ROOT, "ui")

# (local path relative to app/, remote path relative to REMOTE_GATEWAY_PATH)
SYNC_DIRS = [
    ("api/dist/", "api/dist/"),
    ("packages/shared/src/", "packages/shared/src/"),
]
SYNC_FILES = [
    ("package.json", ""),
    ("pnpm-workspace.yaml", ""),
    ("pnpm-lock.yaml", ""),
    ("ecosystem.config.cjs", ""),
    ("api/package.json", "api/"),
    ("packages/shared/package.json", "packages/shared/"),
]
PROTECTED = [".env"]
SHARED_ENV = ".env.prod"
UI_EXCLUDES = ["/.env", ".env.local", ".env.*.local", ".env.dev", ".env.test", ".env.prod", "var/", "vendor/",
               "tests/", ".phpunit.cache/", ".deptrac.cache", "bin/tailwind", "bin/interop-fixture.php"]
REQUIRED_KEYS = ["REMOTE_USER", "REMOTE_HOST", "REMOTE_GATEWAY_PATH", "REMOTE_UI_PATH"]


def parse_env(text):
    env = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        env[key.strip()] = value
    return env


def missing_keys(env):
    return [key for key in REQUIRED_KEYS if not env.get(key)]


def load_env(env_file):
    if not os.path.isfile(env_file):
        print(f"Error: env file not found: {env_file}", file=sys.stderr)
        sys.exit(1)
    with open(env_file, encoding="utf-8") as handle:
        env = parse_env(handle.read())
    missing = missing_keys(env)
    if missing:
        print(f"Error: missing in {env_file}: {', '.join(missing)}", file=sys.stderr)
        sys.exit(1)
    return env


def gateway_post_deploy_command(gateway_path):
    api = shlex.quote(f"{gateway_path}/api")
    root = shlex.quote(gateway_path)
    env_file = shlex.quote(f"{gateway_path}/{SHARED_ENV}")
    return (
        "set -e; "
        "[ -s ~/.nvm/nvm.sh ] && . ~/.nvm/nvm.sh; "
        f"test -f {env_file}; "
        f"cd {root} && "
        "pnpm install --prod --frozen-lockfile && "
        f"cd {api} && "
        f"NODE_ENV=production node --env-file={env_file} dist/database/run-migrations.js && "
        f"cd {root} && "
        "pm2 startOrReload ecosystem.config.cjs --update-env && "
        "pm2 save"
    )


def ui_post_deploy_command(ui_path, gateway_path):
    ui = shlex.quote(ui_path)
    env_file = shlex.quote(f"{gateway_path}/{SHARED_ENV}")
    return (
        "set -e; "
        f"test -f {env_file}; "
        f"cd {ui} && "
        "rm -f .env && "
        f"cp {env_file} .env && "
        "APP_ENV=prod composer install --no-dev --optimize-autoloader --no-interaction && "
        "APP_ENV=prod php bin/console cache:clear"
    )


def rsync_commands(remote, gateway_path, ui_path, go):
    dry_run = [] if go else ["--dry-run"]
    excludes = [arg for name in PROTECTED for arg in ("--exclude", name)]
    commands = []
    for local, target in SYNC_DIRS:
        commands.append(["rsync", "-avz", "--delete"] + excludes + dry_run
                        + [os.path.join(APP_DIR, local), f"{remote}:{gateway_path}/{target}"])
    for local, target in SYNC_FILES:
        commands.append(["rsync", "-avz"] + dry_run
                        + [os.path.join(APP_DIR, local), f"{remote}:{gateway_path}/{target}"])
    ui_excludes = [arg for name in UI_EXCLUDES for arg in ("--exclude", name)]
    commands.append(["rsync", "-avz", "--delete"] + ui_excludes + dry_run
                    + [UI_DIR + "/", f"{remote}:{ui_path}/"])
    return commands


def run(cmd, cwd=None, password=None):
    print(f"  > {' '.join(cmd)}")
    env = None
    if password:
        cmd = ["sshpass", "-e"] + cmd
        env = {**os.environ, "SSHPASS": password}
    result = subprocess.run(cmd, cwd=cwd, env=env)
    if result.returncode != 0:
        print(f"[FAIL] Command failed with exit code {result.returncode}")
        sys.exit(1)


def remote_step(remote, command, go, password):
    cmd = ["ssh", "-o", "ConnectTimeout=30", remote, command]
    if go:
        run(cmd, password=password)
    else:
        print(f"[DRY RUN] {' '.join(cmd)}")


def deploy(env, go):
    remote = f"{env['REMOTE_USER']}@{env['REMOTE_HOST']}"
    gateway_path = env["REMOTE_GATEWAY_PATH"].rstrip("/")
    ui_path = env["REMOTE_UI_PATH"].rstrip("/")
    password = env.get("REMOTE_PASS") or None

    print(f"\n{'=' * 50}")
    print(f"{'DEPLOYING' if go else 'DRY RUN'}: {remote}")
    print(f"  gateway: {gateway_path}")
    print(f"  ui:      {ui_path}")
    print(f"{'=' * 50}\n")

    print("[BUILD]")
    run(["pnpm", "build"], cwd=APP_DIR)
    run(["bin/tailwind", "-i", "assets/app.css", "-o", "public/build/app.css", "--minify"], cwd=UI_DIR)
    print("")

    print("[SYNC]")
    mkdir = (f"mkdir -p {shlex.quote(gateway_path + '/api/dist')} "
             f"{shlex.quote(gateway_path + '/packages/shared/src')} {shlex.quote(ui_path)}")
    remote_step(remote, mkdir, go, password)
    for cmd in rsync_commands(remote, gateway_path, ui_path, go):
        run(cmd, password=password)
    print("")

    print("[POST DEPLOY: GATEWAY]")
    remote_step(remote, gateway_post_deploy_command(gateway_path), go, password)
    print("[POST DEPLOY: UI]")
    remote_step(remote, ui_post_deploy_command(ui_path, gateway_path), go, password)
    if go:
        print("[OK] Deploy complete")
    else:
        print("[DRY RUN] No changes made. Add --go to deploy.")
    print(f"{'=' * 50}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", required=True,
                        help="env file with REMOTE_USER, REMOTE_HOST, REMOTE_GATEWAY_PATH, REMOTE_UI_PATH")
    parser.add_argument("--go", action="store_true", help="deploy for real (default is dry run)")
    args = parser.parse_args()
    deploy(load_env(args.env), args.go)
