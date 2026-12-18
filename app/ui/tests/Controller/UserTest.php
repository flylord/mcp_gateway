<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Crypto\SecretBox;
use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class UserTest extends WebTestCase {
    private KernelBrowser $client;

    private Db $db;

    private int $adminId;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
        $admin = $this->db->createUser('boss@example.com');
        $this->adminId = $admin['id'];
        $this->db->login('boss@example.com', $admin['totp']);
    }

    private function create(string $username): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => $username]));
    }

    private function action(int $id, string $button): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->filter(sprintf('form[action="/users/%d/%s"]', $id, $button))->form());
    }

    private function seedToken(int $id): void {
        $this->db->connection()->insert('refresh_tokens', ['token_hash' => hash('sha256', 'u'.$id), 'family_id' => str_repeat('f', 36), 'user_id' => $id, 'client_id' => 'c', 'resource' => 'r', 'expires_at' => '2099-01-01']);
    }

    private function assertRevoked(string $username, int $id): void {
        self::assertSame(1, (int) $this->db->user($username)['token_generation']);
        self::assertNotNull($this->db->connection()->fetchOne('SELECT revoked_at FROM refresh_tokens WHERE user_id = ?', [$id]));
    }

    private function linkToken(): string {
        $link = $this->client->getCrawler()->filter('[data-activation-link]')->text();
        self::assertMatchesRegularExpression('#^https?://[^/]+/activate/[A-Za-z0-9_-]{43}$#', $link);

        return substr($link, strrpos($link, '/') + 1);
    }

    public function testCreateShowsALinkAndNoSecrets(): void {
        $this->create('Alice@Example.com');
        self::assertResponseIsSuccessful();
        $token = $this->linkToken();
        self::assertSelectorTextNotContains('body', 'otpauth://');
        self::assertSelectorNotExists('[data-temp-password]');
        $row = $this->db->user('alice@example.com');
        self::assertNull($row['password_hash']);
        self::assertNull($row['totp_secret']);
        self::assertSame(0, (int) $row['is_admin']);
        self::assertSame(hash('sha256', $token), $this->db->connection()->fetchOne('SELECT token_hash FROM user_activations WHERE user_id = ?', [$row['id']]));
    }

    public function testListShowsAwaitingActivationThenLinkExpiredAndANewLinkReplacesTheToken(): void {
        $this->create('alice@example.com');
        $id = (int) $this->db->user('alice@example.com')['id'];
        $crawler = $this->client->request('GET', '/users');
        self::assertSelectorTextContains('body', 'Awaiting activation');
        $this->db->connection()->executeStatement('UPDATE user_activations SET expires_at = NOW(3) - INTERVAL 1 HOUR');
        $crawler = $this->client->request('GET', '/users');
        self::assertSelectorTextContains('body', 'Link expired');
        $before = $this->db->connection()->fetchOne('SELECT token_hash FROM user_activations WHERE user_id = ?', [$id]);
        $this->client->submit($crawler->filter(sprintf('form[action="/users/%d/link"]', $id))->form());
        self::assertSame(hash('sha256', $this->linkToken()), $this->db->connection()->fetchOne('SELECT token_hash FROM user_activations WHERE user_id = ?', [$id]));
        self::assertNotSame($before, hash('sha256', $this->linkToken()));
    }

    public function testLinkExpiresIn72HoursUtcWhateverTheSessionTimezone(): void {
        $this->client->disableReboot();
        $this->db->connection()->executeStatement("SET time_zone = '+05:00'");
        $this->create('alice@example.com');
        $minutes = (int) $this->db->connection()->fetchOne('SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(3), expires_at) FROM user_activations');
        self::assertGreaterThanOrEqual(72 * 60 - 1, $minutes);
        self::assertLessThanOrEqual(72 * 60, $minutes);
        $this->client->request('GET', '/users');
        self::assertSelectorTextContains('body', 'Awaiting activation');
    }

    public function testUsernamePattern(): void {
        $this->create('not-an-email');
        self::assertResponseStatusCodeSame(422);
        self::assertSame([], $this->db->user('not-an-email'));
        self::assertSelectorTextContains('#add-user', 'email address of at most 64 characters');
        self::assertInputValueSame('email', 'not-an-email');
    }

    public function testDuplicateUsernameIsRejected(): void {
        $this->create('boss@example.com');
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorTextContains('#add-user', 'already exists');
    }

    public function testCreateGrantsTheChosenServers(): void {
        foreach (['b2b', 'ponude'] as $name) {
            $this->db->connection()->insert('upstreams', ['name' => $name, 'type' => 'mcp', 'url' => 'https://'.$name.'.example.com/mcp', 'auth_type' => 'bearer', 'auth_mode' => 'per_user']);
        }
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => 'carol@example.com', 'upstreams[b2b]' => '1']));
        $this->linkToken();
        $id = (int) $this->db->user('carol@example.com')['id'];
        self::assertSame(['b2b'], $this->db->connection()->fetchFirstColumn('SELECT upstream_name FROM user_upstreams WHERE user_id = ?', [$id]));
    }

    public function testCreateWithTheAdminRole(): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => 'dave@example.com', 'role' => 'admin']));
        $this->linkToken();
        self::assertSame(1, (int) $this->db->user('dave@example.com')['is_admin']);
    }

    public function testResetPasswordClearsItRevokesAndShowsALink(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->seedToken($id);
        $this->action($id, 'reset-password');
        self::assertResponseIsSuccessful();
        $this->linkToken();
        self::assertNull($this->db->user('alice')['password_hash']);
        self::assertNotNull($this->db->user('alice')['totp_secret']);
        $this->assertRevoked('alice', $id);
    }

    public function testResetTotpClearsItRevokesAndShowsALink(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->seedToken($id);
        $this->action($id, 'reset-totp');
        $this->linkToken();
        self::assertSelectorTextNotContains('body', 'otpauth://');
        self::assertNull($this->db->user('alice')['totp_secret']);
        $this->assertRevoked('alice', $id);
    }

    public function testDisableRevokesAndEnableRestores(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->seedToken($id);
        $this->action($id, 'disable');
        self::assertResponseRedirects('/users');
        self::assertSame(1, (int) $this->db->user('alice')['disabled']);
        $this->assertRevoked('alice', $id);
        $this->action($id, 'enable');
        self::assertSame(0, (int) $this->db->user('alice')['disabled']);
    }

    public function testUnlockClearsTheLock(): void {
        $id = $this->db->createUser('alice', admin: false, extra: ['failed_logins' => 5, 'locked_until' => '2099-01-01'])['id'];
        $this->action($id, 'unlock');
        $row = $this->db->user('alice@example.com');
        self::assertSame(0, (int) $row['failed_logins']);
        self::assertNull($row['locked_until']);
    }

    public function testAnAdminCannotDisableThemselves(): void {
        $this->client->request('POST', sprintf('/users/%d/disable', $this->adminId), ['_csrf_token' => 'x']);
        self::assertSame(0, (int) $this->db->user('boss@example.com')['disabled']);
        $crawler = $this->client->request('GET', '/users');
        self::assertCount(0, $crawler->filter(sprintf('form[action="/users/%d/disable"]', $this->adminId)));
    }

    public function testThereIsNoAdminToggle(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->client->request('POST', sprintf('/users/%d/admin', $id), ['_csrf_token' => 'x']);
        self::assertResponseStatusCodeSame(404);
        self::assertSame(0, (int) $this->db->user('alice')['is_admin']);
    }

    public function testSelfDisableIsRefusedEvenWithAValidToken(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $crawler = $this->client->request('GET', '/users');
        $form = $crawler->filter(sprintf('form[action="/users/%d/disable"]', $id))->form();
        $this->client->request('POST', sprintf('/users/%d/disable', $this->adminId), ['_csrf_token' => $form->getValues()['_csrf_token']]);
        self::assertSame(0, (int) $this->db->user('boss@example.com')['disabled']);
    }
}
