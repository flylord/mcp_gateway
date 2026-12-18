<?php

namespace App\Tests\Controller;

use App\Crypto\SecretBox;
use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class UpstreamTest extends WebTestCase {
    private KernelBrowser $client;
    private Db $db;
    private int $bossId;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
        $admin = $this->db->createUser('boss');
        $this->bossId = $admin['id'];
        $this->db->login('boss', $admin['totp']);
    }

    /** @param array<string, string> $fields */
    private function save(string $path, array $fields): void {
        $crawler = $this->client->request('GET', $path);
        $this->client->submit($crawler->selectButton('Save')->form($fields));
    }

    /** @param array<string, string> $over */
    private function createB2b(array $over = []): void {
        $this->save('/upstreams/new', $over + ['name' => 'b2b', 'type' => 'mcp', 'url' => 'https://b2b.example.com/mcp', 'auth_type' => 'bearer', 'secret' => 'tok']);
    }

    /** @return array<string, mixed> */
    private function upstream(string $name): array {
        return $this->db->connection()->fetchAssociative('SELECT * FROM upstreams WHERE name = ?', [$name]) ?: [];
    }

    private function seedForeign(string $name): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->db->connection()->insert('upstreams', ['name' => $name, 'owner_id' => $id, 'type' => 'mcp', 'url' => 'https://x.example.com/mcp', 'auth_type' => 'bearer']);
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

    public function testCreateSetsTheSignedInUserAsOwner(): void {
        $this->createB2b();
        self::assertSame($this->bossId, (int) $this->upstream('b2b')['owner_id']);
    }

    public function testOthersServersAreNotListedAndAre404(): void {
        $this->seedForeign('theirs');
        $crawler = $this->client->request('GET', '/upstreams');
        self::assertCount(0, $crawler->filter('td:contains("theirs")'));
        $this->client->request('GET', '/upstreams/theirs/edit');
        self::assertResponseStatusCodeSame(404);
        $this->client->request('POST', '/upstreams/theirs/delete', ['_csrf_token' => 'x']);
        self::assertResponseStatusCodeSame(404);
        self::assertNotSame([], $this->upstream('theirs'));
    }

    public function testANameUsedByAnotherUserIsTaken(): void {
        $this->seedForeign('b2b');
        $this->createB2b();
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorTextContains('body', 'An MCP server with this name already exists.');
    }

    public function testServerWithoutCredentialIsFlaggedAndNeedsOneOnEdit(): void {
        $this->db->connection()->insert('upstreams', ['name' => 'old', 'owner_id' => $this->bossId, 'type' => 'mcp', 'url' => 'https://old.example.com/mcp', 'auth_type' => 'bearer']);
        $this->client->request('GET', '/upstreams');
        self::assertSelectorTextContains('body', 'No credential');
        $this->save('/upstreams/old/edit', ['secret' => '']);
        self::assertResponseStatusCodeSame(422);
        $this->save('/upstreams/old/edit', ['secret' => 'tok']);
        self::assertResponseRedirects('/upstreams');
    }

    public function testPlainUserManagesOwnServers(): void {
        $user = $this->db->createUser('carol', admin: false);
        $this->client->request('GET', '/logout');
        $this->db->login('carol', $user['totp']);
        $this->createB2b();
        self::assertResponseRedirects('/upstreams');
        self::assertSame($user['id'], (int) $this->upstream('b2b')['owner_id']);
    }

    public function testEverySaveMovesUpdatedAt(): void {
        $this->createB2b();
        $this->db->connection()->executeStatement("UPDATE upstreams SET updated_at = '2020-01-01' WHERE name = 'b2b'");
        $this->save('/upstreams/b2b/edit', ['secret' => '']);
        self::assertNotSame('2020-01-01 00:00:00.000', $this->upstream('b2b')['updated_at']);
    }

    public function testDeleteRemovesTheServer(): void {
        $this->createB2b();
        $crawler = $this->client->request('GET', '/upstreams/b2b/edit');
        $this->client->submit($crawler->selectButton('Delete')->form());
        self::assertResponseRedirects('/upstreams');
        self::assertSame([], $this->upstream('b2b'));
        $this->client->followRedirect();
        self::assertSelectorTextContains('body', 'Deleted b2b.');
    }

    public function testUnknownUpstreamIs404(): void {
        $this->client->request('GET', '/upstreams/nope/edit');
        self::assertResponseStatusCodeSame(404);
    }
}
