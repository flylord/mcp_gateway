# MCP Gateway

Gateway koji ChatGPT konektorima (OAuth) daje pristup tvojim MCP serverima i REST API-jima. Svaki upstream ima svoj URL `/mcp/<ime>` i svoj ChatGPT konektor.

## Lokalno

1. Pokreni zajednički devdb (`~/projects/system/Dockers`, `127.0.0.1:3306`) i napravi bazu i korisnika `mcp_gateway`.
2. U `app/`: `pnpm install`.
3. Kopiraj `app/api/.env.example` u `app/api/.env` i popuni:
   - `DATABASE_*`
   - `GATEWAY_ISSUER`: javni origin gatewaya (lokalno `http://localhost:3010`)
   - `GATEWAY_ENCRYPTION_KEY` i `GATEWAY_JWT_SIGNING_KEY`: svaki sa `openssl rand -base64 32`
4. Kopiraj `app/api/upstreams.example.yaml` u `app/api/upstreams.yaml` i upiši upstreamove.
5. Migracije: `pnpm --filter @mcp-gateway/api migration:run`
6. Start: `scripts/app-manager.sh start`, provera na `GET /health`.

Ako konfiguracija ne valja, API se ne pokreće i ispiše sve greške.

## Upstreamovi (`upstreams.yaml`)

- `type`: `mcp` (podrazumevano, providan proxy) ili `rest` (gateway sam pravi alate iz `openapi:` ili `tools:` bloka).
- `auth.type`: `bearer`, `basic` ili `api_key` (uz `auth.header`).
- `auth.mode`:
  - `shared`: tajna u `.env`, ime promenljive u `secret_env`.
  - `per_user`: svaki korisnik unosi svoj token na `/tokens`.

Primeri za sve slučajeve su u `upstreams.example.yaml`.

## Korisnici

U `app/api`:

- `pnpm user:create <korisnik>`: ispisuje privremenu lozinku i TOTP URI za aplikaciju za autentifikaciju.
- `pnpm user:grant <korisnik> <upstream>`: bez ovoga korisnik ne vidi nijedan upstream.
- Ostalo: `user:list`, `user:reset-password`, `user:reset-totp`, `user:disable`, `user:enable`, `user:unlock`, `user:revoke`, `tokens:revoke-all [korisnik]`.

Pri prvoj prijavi korisnik menja lozinku. Zatim na `/tokens` unosi tokene za `per_user` upstreamove i klikne Proveri.

## ChatGPT

Za svaki upstream dodaj poseban konektor sa URL-om `https://<gateway>/mcp/<ime>`, sa OAuth prijavom. ChatGPT sam pronalazi OAuth podešavanja i šalje korisnika na login stranu gatewaya.

## Produkcija

- Na MyVesta poddomenu sa Let's Encrypt, iza nginx-a, sa proxy šablonom u kome je response buffering isključen. Ručne izmene nginx konfiguracije domena se gube.
- Na serveru ručno napraviti `api/.env` i `api/upstreams.yaml`, a instalirati Node, pnpm i pm2.
- Deploy: popuni `scripts/.env` (šablon `scripts/.env.example`), pa `python3 scripts/deploy.py` za dry run i `python3 scripts/deploy.py --go` za deploy.
- Sačuvaj rezervnu kopiju `GATEWAY_ENCRYPTION_KEY`. Bez njega se sačuvani korisnički tokeni ne mogu dešifrovati.
