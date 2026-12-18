<?php

namespace App\Tests\Controller;

use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class UpstreamLogsTest extends WebTestCase {
    private KernelBrowser $client;
    private Db $db;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
        $admin = $this->db->createUser('boss');
        $this->db->connection()->insert('upstreams', ['name' => 'b2b', 'owner_id' => $admin['id'], 'type' => 'mcp', 'url' => 'https://b2b.example.com/mcp', 'auth_type' => 'bearer']);
        $this->db->login('boss', $admin['totp']);
    }

    /** @param array<string, mixed> $over */
    private function logRow(array $over = []): void {
        $this->db->connection()->insert('connection_log', $over + [
            'upstream' => 'b2b', 'created_at' => '2026-12-18 10:00:00.000', 'method' => 'POST', 'rpc' => 'tools/list',
            'http_status' => 200, 'interrupted' => 0, 'ip' => '192.0.2.1', 'duration_ms' => 12,
        ]);
    }

    public function testListLinksToLogs(): void {
        $this->client->request('GET', '/upstreams');
        self::assertSelectorExists('a[href="/upstreams/b2b/logs"]');
    }

    public function testOwnerSeesRows(): void {
        $this->logRow(['result' => 'upstream_unavailable', 'error' => 'connect ECONNREFUSED 10.0.0.1:443', 'http_status' => 502]);
        $this->client->request('GET', '/upstreams/b2b/logs');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table', 'connect ECONNREFUSED 10.0.0.1:443');
        self::assertSelectorTextContains('table', 'upstream_unavailable');
    }

    public function testEmptyState(): void {
        $this->client->request('GET', '/upstreams/b2b/logs');
        self::assertSelectorTextContains('body', 'No requests logged yet.');
    }

    public function testForeignUpstreamIsNotFound(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->db->connection()->insert('upstreams', ['name' => 'theirs', 'owner_id' => $id, 'type' => 'mcp', 'url' => 'https://x.example.com/mcp', 'auth_type' => 'bearer']);
        $this->client->request('GET', '/upstreams/theirs/logs');
        self::assertResponseStatusCodeSame(404);
    }

    public function testProblemsOnlyHidesSuccessfulRequests(): void {
        $this->logRow(['rpc' => 'initialize']);
        $this->logRow(['result' => 'upstream_timeout', 'http_status' => 504]);
        $this->client->request('GET', '/upstreams/b2b/logs?problems=1');
        self::assertSelectorTextContains('table', 'upstream_timeout');
        self::assertSelectorTextNotContains('table', 'initialize');
    }

    public function testSecondPageShowsOlderRows(): void {
        for ($i = 0; $i < 51; $i++) {
            $this->logRow(['created_at' => sprintf('2026-12-18 10:%02d:%02d.000', intdiv($i, 60), $i % 60), 'rpc' => $i === 0 ? 'oldest' : 'tools/list']);
        }
        $this->client->request('GET', '/upstreams/b2b/logs');
        self::assertSelectorTextNotContains('table', 'oldest');
        self::assertSelectorExists('a[href="/upstreams/b2b/logs?page=2"]');
        $this->client->request('GET', '/upstreams/b2b/logs?page=2');
        self::assertSelectorTextContains('table', 'oldest');
    }

    public function testHugePageDoesNotFail(): void {
        $this->client->request('GET', '/upstreams/b2b/logs?page=999999999999999999');
        self::assertResponseIsSuccessful();
    }

    public function testDeletingAnUpstreamDropsItsLogs(): void {
        $this->logRow();
        $crawler = $this->client->request('GET', '/upstreams/b2b/edit');
        $this->client->submit($crawler->selectButton('Delete')->form());
        self::assertSame(0, (int) $this->db->connection()->fetchOne("SELECT COUNT(*) FROM connection_log WHERE upstream = 'b2b'"));
    }
}
