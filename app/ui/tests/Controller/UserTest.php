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

    public function testCreateShowsPasswordAndQrOnceAndStoresSafely(): void {
        $this->create('Alice@Example.com');
        self::assertResponseIsSuccessful();
        $password = $this->client->getCrawler()->filter('[data-temp-password]')->text();
        self::assertSame(24, strlen($password));
        self::assertSelectorExists('img[alt="TOTP QR code"]');
        self::assertSelectorTextContains('body', 'otpauth://totp/');
        $row = $this->db->user('alice@example.com');
        self::assertStringStartsWith('$argon2id$', (string) $row['password_hash']);
        self::assertTrue(password_verify($password, (string) $row['password_hash']));
        self::assertSame(20, strlen(SecretBox::open($this->db->key(), (string) $row['totp_secret'])));
        self::assertSame(1, (int) $row['must_change_password']);
        self::assertSame(0, (int) $row['is_admin']);
        $this->client->request('GET', '/users');
        self::assertSelectorNotExists('[data-temp-password]');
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
        self::assertSelectorExists('[data-temp-password]');
        $id = (int) $this->db->user('carol@example.com')['id'];
        self::assertSame(['b2b'], $this->db->connection()->fetchFirstColumn('SELECT upstream_name FROM user_upstreams WHERE user_id = ?', [$id]));
    }

    public function testCreateWithTheAdminRole(): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => 'dave@example.com', 'role' => 'admin']));
        self::assertSelectorExists('[data-temp-password]');
        self::assertSame(1, (int) $this->db->user('dave@example.com')['is_admin']);
    }

    public function testCreateWithAChosenPassword(): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => 'erin@example.com', 'password' => 'chosen-secret-1']));
        self::assertSelectorTextContains('[data-temp-password]', 'chosen-secret-1');
        self::assertSelectorTextNotContains('body', 'must be changed');
        $row = $this->db->user('erin@example.com');
        self::assertTrue(password_verify('chosen-secret-1', (string) $row['password_hash']));
        self::assertSame(0, (int) $row['must_change_password']);
    }

    public function testCreateRejectsAShortPassword(): void {
        $crawler = $this->client->request('GET', '/users');
        $this->client->submit($crawler->selectButton('Create user')->form(['email' => 'frank@example.com', 'password' => 'short']));
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorTextContains('#add-user', 'at least 8 characters');
        self::assertSame([], $this->db->user('frank@example.com'));
    }

    public function testResetPasswordRevokesAndForcesAChange(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $this->seedToken($id);
        $this->action($id, 'reset-password');
        self::assertResponseIsSuccessful();
        self::assertSelectorExists('[data-temp-password]');
        self::assertSame(1, (int) $this->db->user('alice')['must_change_password']);
        $this->assertRevoked('alice', $id);
    }

    public function testResetTotpRevokesAndShowsANewQr(): void {
        $id = $this->db->createUser('alice', admin: false)['id'];
        $before = $this->db->user('alice')['totp_secret'];
        $this->seedToken($id);
        $this->action($id, 'reset-totp');
        self::assertSelectorExists('img[alt="TOTP QR code"]');
        self::assertNotSame($before, $this->db->user('alice')['totp_secret']);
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
