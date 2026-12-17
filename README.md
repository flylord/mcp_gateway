# MCP Gateway

Gateway koji ChatGPT konektorima (OAuth) daje pristup tvojim MCP serverima i REST API-jima. Svaki upstream ima svoj URL `/mcp/<ime>` i svoj ChatGPT konektor.

## Lokalno

1. Pokreni zajednički devdb (`~/projects/system/Dockers`, `127.0.0.1:3306`) i napravi bazu i korisnika `mcp_gateway`.
2. U `app/`: `pnpm install`.
3. Kopiraj `app/api/.env.example` u `app/api/.env` i popuni:
   - `DATABASE_*`
   - `GATEWAY_ISSUER`: javni origin gatewaya (lokalno `http://localhost:3010`)
   - `GATEWAY_ENCRYPTION_KEY` i `GATEWAY_JWT_SIGNING_KEY`: svaki sa `openssl rand -base64 32`
4. Migracije: `pnpm --filter @mcp-gateway/api migration:run`
5. Prvi admin, iz root foldera: `docker compose -f Dockers/docker-compose.yml exec symfony bin/console app:admin:create <email>` (posle koraka 7). Ispisuje privremenu lozinku, TOTP URI i QR kod za skeniranje.
6. Start: `scripts/app-manager.sh start`, provera na `GET /health`.
7. Admin aplikacija: podešavanje u `ui/README.md`, pa `scripts/app-manager.sh start ui` (Docker `symfony` servis, PHP 8.4, Apache, http://localhost:11520).

Ako konfiguracija ne valja, API se ne pokreće i ispiše sve greške.

## Upstreamovi (admin aplikacija)

Upstreamovi su u tabeli `upstreams` i dodaju se u admin aplikaciji na `/upstreams`. Gateway ih čita pri svakom zahtevu, restart nije potreban. Lista prikazuje ChatGPT URL konektora.

- `type`: `mcp` (podrazumevano, providan proxy) ili `rest` (gateway sam pravi alate iz `openapi:` ili `tools:` bloka).
- `auth.type`: `bearer`, `basic` ili `api_key` (uz `auth.header`).
- `auth.mode`:
  - `shared`: tajnu upisuješ u formu, čuva se šifrovana sa `GATEWAY_ENCRYPTION_KEY`.
  - `per_user`: svaki korisnik unosi svoj token na `/tokens`.

Za `rest` se `openapi:` ili `tools:` blok upisuje kao YAML ili JSON. `openapi.spec` je http(s) URL ili ceo spec u bloku.

## Korisnici

U admin aplikaciji na `/users`: kreiranje, reset lozinke i TOTP, otključavanje, isključivanje, admin prava i pristup upstreamovima (`/users/<id>/access`). Na admin prijavu ulaze samo admini.

Isto preko CLI u `app/api`:

- `pnpm user:create <email> [--password <lozinka>]`: običan korisnik, bez admin prava. Bez `--password` lozinka se generiše. Lozinka je privremena i menja se pri prvom loginu. Ispisuje lozinku, TOTP URI i QR kod za aplikaciju za autentifikaciju.
- `pnpm user:grant <korisnik> <upstream>`: bez ovoga korisnik ne vidi nijedan upstream.
- Admin prava se daju i oduzimaju na strani Users u admin UI-ju.
- Ostalo: `user:list`, `user:reset-password`, `user:reset-totp`, `user:disable`, `user:enable`, `user:unlock`, `user:revoke`, `tokens:revoke-all [korisnik]`.

Pri prvoj prijavi korisnik menja lozinku. Zatim na `/tokens` unosi tokene za `per_user` upstreamove i klikne Proveri.

## ChatGPT

Za svaki upstream dodaj poseban konektor sa URL-om `https://<gateway>/mcp/<ime>`, sa OAuth prijavom. ChatGPT sam pronalazi OAuth podešavanja i šalje korisnika na login stranu gatewaya.

## Produkcija

- Na MyVesta poddomenu sa Let's Encrypt, iza nginx-a, sa proxy šablonom u kome je response buffering isključen. Ručne izmene nginx konfiguracije domena se gube.
- Na serveru ručno napraviti `api/.env`, a instalirati Node, pnpm i pm2. Upstreamove dodati u admin aplikaciji.
- Deploy: popuni `scripts/.env` (šablon `scripts/.env.example`), pa `python3 scripts/deploy.py` za dry run i `python3 scripts/deploy.py --go` za deploy.
- Sačuvaj rezervnu kopiju `GATEWAY_ENCRYPTION_KEY`. Bez njega se sačuvani korisnički tokeni ne mogu dešifrovati.
