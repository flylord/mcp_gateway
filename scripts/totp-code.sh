#!/usr/bin/env bash
# Prints the current TOTP code of local admins, or of the user given as the first argument.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

docker compose -f "$ROOT/Dockers/docker-compose.yml" exec -T -e TOTP_USER="${1:-}" symfony php -r '
require "vendor/autoload.php";
(new Symfony\Component\Dotenv\Dotenv())->bootEnv("/var/www/html/.env");
$u = parse_url($_ENV["DATABASE_URL"]);
$pdo = new PDO(
    sprintf("mysql:host=%s;port=%d;dbname=%s", $u["host"], $u["port"] ?? 3306, ltrim($u["path"], "/")),
    urldecode($u["user"]),
    urldecode($u["pass"] ?? ""),
);
$key = new App\Infrastructure\GatewayKey($_ENV["GATEWAY_ENCRYPTION_KEY"]);
$user = getenv("TOTP_USER");
$sql = "SELECT username, totp_secret FROM users WHERE totp_secret IS NOT NULL AND "
    . ($user === "" ? "is_admin = 1" : "username = ?");
$stmt = $pdo->prepare($sql);
$stmt->execute($user === "" ? [] : [strtolower(trim($user))]);
$found = false;
foreach ($stmt as $row) {
    $found = true;
    $code = App\Crypto\Totp::code(App\Crypto\SecretBox::open($key->bytes, $row["totp_secret"]), time());
    printf("%s %s (%ds left)\n", $row["username"], $code, 30 - time() % 30);
}
if (!$found) {
    fwrite(STDERR, "No matching user with a TOTP secret.\n");
    exit(1);
}
'
