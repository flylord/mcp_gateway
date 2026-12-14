# Admin UI and upstreams in the database

## Intent

The gateway exists so Human can add MCP servers and use them from ChatGPT. Today adding one means editing `upstreams.yaml` on the server, restarting, and running `pnpm user:grant`. Human wants a web UI for this. The YAML file is removed entirely.

## Goals

- A separate admin web app where an admin adds, edits and deletes MCP servers, creates and manages users, and sets which MCP servers each user may use.
- After saving, the UI shows the ChatGPT connector URL (`https://<gateway domain>/mcp/<name>`) with a copy button.
- The gateway picks up changes without a restart.

## Non-goals

- No import of the existing `upstreams.yaml`: nothing is deployed, there is no data to keep.
- No admin API in the gateway.
- The per user "My tokens" page stays in the gateway, unchanged in purpose.

## Anti-goals

- The two apps must not depend on each other at runtime. Either can be down while the other runs.
- Two apps must not own the same schema.

## Constraints

- Two fully independent apps sharing one MariaDB database: locally the shared devdb (`~/projects/system/Dockers`, `127.0.0.1:3306`, database `mcp_gateway`), in production the MyVesta MariaDB.
- Gateway: existing NestJS app in `app/`.
- UI app: PHP Symfony, Twig templates (plain HTML) and Tailwind. Local PHP is 8.5.4 with `PASSWORD_ARGON2ID`, Composer 2.9.5; the `symfony` CLI is not installed.
- Production UI: a plain PHP site on MyVesta on its own subdomain, no proxy template.

## Approaches considered

1. **Symfony UI writes the database directly, gateway reads it (chosen).** Matches "fully independent". Cost: both apps must agree on the encryption format and the password hash format.
2. **Admin API in the gateway, UI calls it.** Rejected: the UI would depend on the gateway.
3. **Symfony with Doctrine ORM and its own migrations.** Rejected: two apps would change one schema.

## Design

**Schema ownership.** The gateway owns every table through its TypeORM migrations. The UI uses Doctrine DBAL with raw SQL, no ORM, no Doctrine migrations. PHP sessions are stored in files, not in the database.

**New gateway migration.**
- Table `upstreams`: `name` (PK, `^[a-z0-9][a-z0-9_-]{0,63}$`), `type` (`mcp` or `rest`), `url`, `auth_type` (`bearer`, `basic`, `api_key`), `auth_header` (nullable, only for `api_key`), `auth_mode` (`shared` or `per_user`), `secret` (varbinary, nullable, encrypted, only for `shared`), `rest_config` (JSON, nullable, only for `rest`: the current `openapi` or `tools` block), `created_at`, `updated_at`.
- Column `users.is_admin` (tinyint, default 0).
- `user_upstreams` and `user_credentials` get a foreign key to `upstreams.name` with cascade on delete.

**Gateway changes.**
- Delete `upstreams.yaml`, `upstreams.example.yaml`, `UPSTREAMS_FILE`, the YAML parsing in `config/upstreams.ts`, and `secret_env` with shared secrets in `.env`.
- Read upstreams from the database on every request, through one service that replaces every `config.upstreams` use (`mcp.controller.ts`, `mcp.provider.ts`, `discovery.controller.ts`, `authorize.provider.ts`, `tokens.controller.ts`, `cli/main.ts`).
- The REST tool registry is built per upstream from `rest_config` and rebuilt when `updated_at` changes. An OpenAPI spec given as a file path is no longer supported, only a URL or inline content.
- CLI: `user:create` gains `--admin`, and `user:set-admin <username> <0|1>` is added, so the first admin can be created.

**Shared formats both apps must match.**
- Encryption: AES-256-GCM, key `GATEWAY_ENCRYPTION_KEY` (base64, 32 bytes), stored as iv (12 bytes) + tag (16) + ciphertext. Shared secrets in `upstreams.secret` use no AAD. `user_credentials` keep the AAD from `crypto/credential-box.ts`, but only the gateway writes them.
- TOTP secrets: same format, no AAD (as in `cli/user-admin.ts`).
- Passwords: argon2id, memory 19456 KiB, time 2, parallelism 1, PHC string. PHP `password_hash(PASSWORD_ARGON2ID, ...)` and `password_verify` must interoperate with `@node-rs/argon2`; verified by a test in each direction.

**UI app (`ui/` at repo root).**
- Login: username, password, TOTP, only for `is_admin = 1` and not disabled. Lockout after 5 failed attempts using the same `failed_logins` and `locked_until` columns. CSRF on every form.
- Pages: MCP servers (list, add, edit, delete, copy ChatGPT URL); users (create with TOTP QR code and temporary password, reset password, reset TOTP, unlock, disable and enable, set admin); access (checkboxes of MCP servers per user). Disable also increments `users.token_generation` and revokes refresh tokens, as the gateway CLI does.
- For `type: rest`, `rest_config` is edited as JSON in a textarea and validated on save.
- Tailwind built with the standalone Tailwind CLI, no Node build in the UI app.
- Config in `ui/.env.local`: `DATABASE_URL`, `GATEWAY_ENCRYPTION_KEY`, `GATEWAY_PUBLIC_URL` (for the ChatGPT URL).

**Calls made by Claude after the builder check.**
- An upstream's `name` cannot be changed after creation; the edit form locks it. Renaming is delete and add.
- Token revocation (increment `token_generation`, revoke refresh tokens, delete unused auth codes) runs on disable, reset password, reset TOTP, and removing a user's access to an upstream. Deleting an upstream revokes the tokens of every user who had access to it.
- `rest_config` is accepted as YAML or JSON (JSON is valid YAML), parsed with `symfony/yaml` in the UI and the `yaml` package in the gateway, and stored as JSON.
- `auth_type` and `auth_mode` may be changed. Switching to `per_user` deletes `upstreams.secret`; switching to `shared` or changing `auth_type` deletes that upstream's `user_credentials`. A shared `basic` secret is entered as user and password and stored as `user:password`.

**Deploy.** The gateway deploy script loses `upstreams.yaml` from its protected files. The UI app gets its own deploy path; its script is a later step.

## Left to the builder

- Symfony version and bundle choice, Twig layout, Tailwind styling.
- How the gateway caches upstream reads within one request.
- Test layout in the UI app.
