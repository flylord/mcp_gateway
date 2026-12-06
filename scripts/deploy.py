#!/usr/bin/env python3
"""
MCP Gateway deploy script.

Usage:
  python3 scripts/deploy.py                  # dry run, host from scripts/.env
  python3 scripts/deploy.py --go             # deploy
  python3 scripts/deploy.py --env <file>     # other env file
"""

import argparse
import os
import shlex
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
APP_DIR = os.path.join(PROJECT_ROOT, "app")
DEFAULT_ENV = os.path.join(SCRIPT_DIR, ".env")

# (local path relative to app/, remote path relative to REMOTE_PATH)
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
PROTECTED = [".env", "upstreams.yaml"]
REQUIRED_KEYS = ["REMOTE_USER", "REMOTE_HOST", "REMOTE_PATH"]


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


def post_deploy_command(remote_path):
    api = shlex.quote(f"{remote_path}/api")
    root = shlex.quote(remote_path)
    return (
        "set -e; "
        "[ -s ~/.nvm/nvm.sh ] && . ~/.nvm/nvm.sh; "
        f"cd {root} && "
        "pnpm install --prod --frozen-lockfile && "
        f"cd {api} && "
        "NODE_ENV=production pnpm run migration:prod && "
        f"cd {root} && "
        "pm2 startOrReload ecosystem.config.cjs --update-env && "
        "pm2 save"
    )


def rsync_commands(remote, remote_path, go):
    dry_run = [] if go else ["--dry-run"]
    excludes = [arg for name in PROTECTED for arg in ("--exclude", name)]
    commands = []
    for local, target in SYNC_DIRS:
        commands.append(["rsync", "-avz", "--delete"] + excludes + dry_run
                        + [os.path.join(APP_DIR, local), f"{remote}:{remote_path}/{target}"])
    for local, target in SYNC_FILES:
        commands.append(["rsync", "-avz"] + dry_run
                        + [os.path.join(APP_DIR, local), f"{remote}:{remote_path}/{target}"])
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


def deploy(env, go):
    remote = f"{env['REMOTE_USER']}@{env['REMOTE_HOST']}"
    remote_path = env["REMOTE_PATH"].rstrip("/")
    password = env.get("REMOTE_PASS") or None

    print(f"\n{'=' * 50}")
    print(f"{'DEPLOYING' if go else 'DRY RUN'}: {remote}:{remote_path}")
    print(f"{'=' * 50}\n")

    print("[BUILD]")
    run(["pnpm", "build"], cwd=APP_DIR)
    print("")

    print("[SYNC]")
    mkdir = ["ssh", "-o", "ConnectTimeout=30", remote,
             f"mkdir -p {shlex.quote(remote_path + '/api/dist')} "
             f"{shlex.quote(remote_path + '/packages/shared/src')}"]
    if go:
        run(mkdir, password=password)
    else:
        print(f"[DRY RUN] {' '.join(mkdir)}")
    for cmd in rsync_commands(remote, remote_path, go):
        run(cmd, password=password)
    print("")

    print("[POST DEPLOY]")
    cmd = ["ssh", "-o", "ConnectTimeout=30", remote, post_deploy_command(remote_path)]
    if go:
        run(cmd, password=password)
        print("[OK] Deploy complete")
    else:
        print(f"[DRY RUN] {' '.join(cmd)}")
        print("[DRY RUN] No changes made. Add --go to deploy.")
    print(f"{'=' * 50}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=DEFAULT_ENV,
                        help="env file with REMOTE_USER, REMOTE_HOST, REMOTE_PATH (default scripts/.env)")
    parser.add_argument("--go", action="store_true", help="deploy for real (default is dry run)")
    args = parser.parse_args()
    deploy(load_env(args.env), args.go)
