<?php

namespace App\Tests\Controller;

use App\Crypto\SecretBox;
use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class UpstreamTest extends WebTestCase {
    private KernelBrowser $client;
    private Db $db;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
        $admin = $this->db->createUser('boss');
        $this->db->login('boss', $admin['totp']);
    }

    /** @param array<string, string> $fields */
    private function save(string $path, array $fields): void {
        $crawler = $this->client->request('GET', $path);
        $this->client->submit($crawler->selectButton('Save')->form($fields));
    }

    /** @param array<string, string> $over */
    private function createB2b(array $over = []): void {
        $this->save('/upstreams/new', $over + ['name' => 'b2b', 'type' => 'mcp', 'url' => 'https://b2b.example.com/mcp', 'auth_type' => 'bearer', 'auth_mode' => 'shared', 'secret' => 'tok']);
    }

    /** @return array<string, mixed> */
    private function upstream(string $name): array {
        return $this->db->connection()->fetchAssociative('SELECT * FROM upstreams WHERE name = ?', [$name]) ?: [];
    }

    private function seedUserWithCredential(string $username, string $upstream): int {
        $id = $this->db->createUser($username, admin: false)['id'];
        $db = $this->db->connection();
        $db->insert('user_upstreams', ['user_id' => $id, 'upstream_name' => $upstream]);
        $db->insert('user_credentials', ['user_id' => $id, 'upstream_name' => $upstream, 'credential' => 'x', 'key_version' => 1]);
        $db->insert('refresh_tokens', ['token_hash' => hash('sha256', (string) $id), 'family_id' => str_repeat('f', 36), 'user_id' => $id, 'client_id' => 'c', 'resource' => 'r', 'expires_at' => '2099-01-01']);

        return $id;
    }

    public function testCreateStoresTheSealedSecretAndShowsTheChatGptUrl(): void {
        $this->createB2b();
        self::assertResponseRedirects('/upstreams');
        $this->client->followRedirect();
        self::assertSelectorTextContains('body', 'https://gw.example.com/mcp/b2b');
        self::assertSame('tok', SecretBox::open($this->db->key(), $this->upstream('b2b')['secret']));
    }

    public function testInvalidFormIsShownAgainWithErrors(): void {
        $this->createB2b(['url' => 'nope']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame([], $this->upstream('b2b'));
    }

    public function testSwitchingToPerUserDropsTheSharedSecret(): void {
        $this->createB2b();
        $this->save('/upstreams/b2b/edit', ['auth_mode' => 'per_user', 'secret' => '']);
        self::assertResponseRedirects('/upstreams');
        self::assertNull($this->upstream('b2b')['secret']);
    }

    public function testSwitchingToSharedDeletesUserCredentials(): void {
        $this->createB2b(['auth_mode' => 'per_user', 'secret' => '']);
        $this->seedUserWithCredential('alice', 'b2b');
        $this->save('/upstreams/b2b/edit', ['auth_mode' => 'shared', 'secret' => 'tok']);
        self::assertResponseRedirects('/upstreams');
        self::assertSame(0, (int) $this->db->connection()->fetchOne("SELECT COUNT(*) FROM user_credentials WHERE upstream_name = 'b2b'"));
    }

    public function testChangingAuthTypeDeletesUserCredentials(): void {
        $this->createB2b(['auth_mode' => 'per_user', 'secret' => '']);
        $this->seedUserWithCredential('alice', 'b2b');
        $this->save('/upstreams/b2b/edit', ['auth_type' => 'basic']);
        self::assertResponseRedirects('/upstreams');
        self::assertSame(0, (int) $this->db->connection()->fetchOne("SELECT COUNT(*) FROM user_credentials WHERE upstream_name = 'b2b'"));
    }

    public function testEditKeepsCredentialsWhenAuthIsUnchanged(): void {
        $this->createB2b(['auth_mode' => 'per_user', 'secret' => '']);
        $this->seedUserWithCredential('alice', 'b2b');
        $this->save('/upstreams/b2b/edit', ['url' => 'https://b2b.example.com/v2/mcp']);
        self::assertSame(1, (int) $this->db->connection()->fetchOne("SELECT COUNT(*) FROM user_credentials WHERE upstream_name = 'b2b'"));
    }

    public function testEverySaveMovesUpdatedAt(): void {
        $this->createB2b();
        $this->db->connection()->executeStatement("UPDATE upstreams SET updated_at = '2020-01-01' WHERE name = 'b2b'");
        $this->save('/upstreams/b2b/edit', ['secret' => '']);
        self::assertNotSame('2020-01-01 00:00:00.000', $this->upstream('b2b')['updated_at']);
    }

    public function testDeleteRemovesGrantsAndRevokesTokens(): void {
        $this->createB2b();
        $id = $this->seedUserWithCredential('alice', 'b2b');
        $crawler = $this->client->request('GET', '/upstreams/b2b/edit');
        $this->client->submit($crawler->selectButton('Delete')->form());
        self::assertResponseRedirects('/upstreams');
        self::assertSame([], $this->upstream('b2b'));
        $db = $this->db->connection();
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM user_upstreams WHERE user_id = ?', [$id]));
        self::assertSame(1, (int) $this->db->user('alice')['token_generation']);
        self::assertNotNull($db->fetchOne('SELECT revoked_at FROM refresh_tokens WHERE user_id = ?', [$id]));
    }

    public function testUnknownUpstreamIs404(): void {
        $this->client->request('GET', '/upstreams/nope/edit');
        self::assertResponseStatusCodeSame(404);
    }
}
