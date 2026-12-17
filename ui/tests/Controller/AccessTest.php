<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class AccessTest extends WebTestCase {
    private KernelBrowser $client;

    private Db $db;

    private int $alice;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
        $admin = $this->db->createUser('boss');
        $this->db->login('boss', $admin['totp']);
        $db = $this->db->connection();
        foreach (['b2b', 'ponude'] as $name) {
            $db->insert('upstreams', ['name' => $name, 'type' => 'mcp', 'url' => 'https://'.$name.'.example.com/mcp', 'auth_type' => 'bearer', 'auth_mode' => 'per_user']);
        }
        $this->alice = $this->db->createUser('alice', admin: false)['id'];
        $db->insert('user_upstreams', ['user_id' => $this->alice, 'upstream_name' => 'b2b']);
        $db->insert('user_credentials', ['user_id' => $this->alice, 'upstream_name' => 'b2b', 'credential' => 'x', 'key_version' => 1]);
        $db->insert('refresh_tokens', ['token_hash' => hash('sha256', 'alice'), 'family_id' => str_repeat('f', 36), 'user_id' => $this->alice, 'client_id' => 'c', 'resource' => 'r', 'expires_at' => '2099-01-01']);
    }

    /** @param list<string> $upstreams */
    private function save(array $upstreams): void {
        $crawler = $this->client->request('GET', sprintf('/users/%d/access', $this->alice));
        $form = $crawler->selectButton('Save access')->form();
        foreach (['b2b', 'ponude'] as $name) {
            $box = $form['upstreams['.$name.']'];
            assert($box instanceof \Symfony\Component\DomCrawler\Field\ChoiceFormField);
            if (in_array($name, $upstreams, true)) {
                $box->tick();
            } else {
                $box->untick();
            }
        }
        $this->client->submit($form);
    }

    /** @return list<string> */
    private function grants(): array {
        return $this->db->connection()->fetchFirstColumn('SELECT upstream_name FROM user_upstreams WHERE user_id = ? ORDER BY upstream_name', [$this->alice]);
    }

    public function testPageShowsCurrentGrants(): void {
        $crawler = $this->client->request('GET', sprintf('/users/%d/access', $this->alice));
        self::assertResponseIsSuccessful();
        self::assertCount(1, $crawler->filter('input[name="upstreams[b2b]"][checked]'));
        self::assertCount(0, $crawler->filter('input[name="upstreams[ponude]"][checked]'));
    }

    public function testAddingAGrantDoesNotRevoke(): void {
        $this->save(['b2b', 'ponude']);
        self::assertResponseRedirects('/users');
        self::assertSame(['b2b', 'ponude'], $this->grants());
        self::assertSame(0, (int) $this->db->user('alice')['token_generation']);
        self::assertNull($this->db->connection()->fetchOne('SELECT revoked_at FROM refresh_tokens WHERE user_id = ?', [$this->alice]));
    }

    public function testRemovingAGrantRevokesAndDeletesItsCredential(): void {
        $this->save(['ponude']);
        self::assertResponseRedirects('/users');
        self::assertSame(['ponude'], $this->grants());
        self::assertSame(1, (int) $this->db->user('alice')['token_generation']);
        self::assertNotNull($this->db->connection()->fetchOne('SELECT revoked_at FROM refresh_tokens WHERE user_id = ?', [$this->alice]));
        self::assertSame(0, (int) $this->db->connection()->fetchOne('SELECT COUNT(*) FROM user_credentials WHERE user_id = ?', [$this->alice]));
    }

    public function testUnknownUpstreamNamesAreIgnored(): void {
        $crawler = $this->client->request('GET', sprintf('/users/%d/access', $this->alice));
        $token = $crawler->filter('input[name="_csrf_token"]')->attr('value');
        $this->client->request('POST', sprintf('/users/%d/access', $this->alice), ['_csrf_token' => $token, 'upstreams' => ['b2b' => '1', 'ghost' => '1']]);
        self::assertSame(['b2b'], $this->grants());
    }
}
