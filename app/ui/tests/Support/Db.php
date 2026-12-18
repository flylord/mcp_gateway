<?php

declare(strict_types=1);

namespace App\Tests\Support;

use App\Crypto\SecretBox;
use App\Crypto\Totp;
use App\Infrastructure\GatewayKey;
use App\Security\PasswordHasher;
use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;

/** Test data on mcp_gateway_test; the schema comes from migrations/. */
final readonly class Db {
    public function __construct(private KernelBrowser $client) {
    }

    public function connection(): Connection {
        $connection = $this->client->getContainer()->get(Connection::class);
        assert($connection instanceof Connection);

        return $connection;
    }

    public function key(): string {
        $key = $this->client->getContainer()->get(GatewayKey::class);
        assert($key instanceof GatewayKey);

        return $key->bytes;
    }

    public function reset(): void {
        $db = $this->connection();
        $db->executeStatement('DELETE FROM connection_log');
        $db->executeStatement('DELETE FROM users');
        $db->executeStatement('DELETE FROM upstreams');
    }

    /**
     * @param array<string, mixed> $extra
     * @return array{id: int, totp: string}
     */
    public function createUser(string $username, string $password = 'correct horse battery', bool $admin = true, array $extra = []): array {
        $totp = Totp::generateSecret();
        $this->connection()->insert('users', $extra + [
            'username' => $username,
            'password_hash' => PasswordHasher::hash($password),
            'totp_secret' => SecretBox::seal($this->key(), $totp),
            'is_admin' => $admin ? 1 : 0,
            'must_change_password' => 0,
        ]);

        return ['id' => (int) $this->connection()->lastInsertId(), 'totp' => $totp];
    }

    /** @return array<string, mixed> */
    public function user(string $username): array {
        return $this->connection()->fetchAssociative('SELECT * FROM users WHERE username = ?', [$username]) ?: [];
    }

    public function login(string $username, string $totp, string $password = 'correct horse battery'): void {
        $crawler = $this->client->request('GET', '/login');
        $form = $crawler->selectButton('Sign in')->form([
            'username' => $username,
            'password' => $password,
            'totp' => Totp::code($totp, time()),
        ]);
        $this->client->submit($form);
    }
}
