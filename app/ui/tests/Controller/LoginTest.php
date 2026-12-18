<?php

namespace App\Tests\Controller;

use App\Crypto\Totp;
use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\KernelBrowser;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;

final class LoginTest extends WebTestCase {
    private KernelBrowser $client;
    private Db $db;

    protected function setUp(): void {
        $this->client = self::createClient();
        $this->db = new Db($this->client);
        $this->db->reset();
    }

    public function testAdminSignsInAndLandsOnUpstreams(): void {
        $admin = $this->db->createUser('boss');
        $this->db->login('boss', $admin['totp']);
        self::assertResponseRedirects('/upstreams');
    }

    public function testUserSignsInSeesServersButNotUsers(): void {
        $user = $this->db->createUser('alice', admin: false);
        $this->db->login('alice', $user['totp']);
        self::assertResponseRedirects('/upstreams');
        $crawler = $this->client->request('GET', '/upstreams');
        self::assertResponseIsSuccessful();
        self::assertCount(0, $crawler->filter('nav a[href="/users"]'));
        self::assertSame(0, (int) $this->db->user('alice')['failed_logins']);
        $this->client->request('GET', '/users');
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', '/users/new', ['email' => 'x@example.com']);
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', sprintf('/users/%d/reset-password', $user['id']), ['_csrf_token' => 'x']);
        self::assertResponseStatusCodeSame(403);
    }

    public function testAdminSeesUsersInTheMenu(): void {
        $admin = $this->db->createUser('boss');
        $this->db->login('boss', $admin['totp']);
        $crawler = $this->client->request('GET', '/upstreams');
        self::assertCount(1, $crawler->filter('nav a[href="/users"]'));
    }

    public function testAdminAwaitingActivationIsRejectedWithoutAnError(): void {
        $admin = $this->db->createUser('boss', extra: ['password_hash' => null]);
        $this->db->login('boss', $admin['totp']);
        self::assertResponseRedirects('/login');
        self::assertSame(0, (int) $this->db->user('boss')['failed_logins']);
    }

    public function testWrongCodeIsRejected(): void {
        $this->db->createUser('boss');
        $this->db->login('boss', Totp::generateSecret());
        self::assertResponseRedirects('/login');
    }

    public function testFifthFailureLocksAndALockedAdminCannotSignIn(): void {
        $admin = $this->db->createUser('boss');
        for ($i = 0; $i < 5; ++$i) {
            $this->db->login('boss', $admin['totp'], 'wrong');
        }
        self::assertNotNull($this->db->user('boss')['locked_until']);
        $this->db->login('boss', $admin['totp']);
        self::assertResponseRedirects('/login');
    }

    public function testDisabledAdminIsRejected(): void {
        $admin = $this->db->createUser('boss', extra: ['disabled' => 1]);
        $this->db->login('boss', $admin['totp']);
        self::assertResponseRedirects('/login');
    }

    public function testMissingCsrfIsRejected(): void {
        $admin = $this->db->createUser('boss');
        $this->client->request('POST', '/login', ['username' => 'boss', 'password' => 'correct horse battery', 'totp' => Totp::code($admin['totp'], time())]);
        self::assertResponseRedirects('/login');
        $this->client->request('GET', '/upstreams');
        self::assertResponseRedirects('/login');
    }

    public function testPagesNeedASignIn(): void {
        $this->client->request('GET', '/upstreams');
        self::assertResponseRedirects('/login');
    }

    public function testTemporaryPasswordMustBeChangedFirst(): void {
        $admin = $this->db->createUser('boss', extra: ['must_change_password' => 1]);
        $this->db->login('boss', $admin['totp']);
        self::assertResponseRedirects('/password');
        $this->client->request('GET', '/upstreams');
        self::assertResponseRedirects('/password');
        $crawler = $this->client->request('GET', '/password');
        $this->client->submit($crawler->selectButton('Change password')->form(['password' => 'a much better password', 'confirm' => 'a much better password']));
        self::assertResponseRedirects('/upstreams');
        self::assertSame(0, (int) $this->db->user('boss')['must_change_password']);
    }

    public function testDemotedAdminIsSignedOutOnTheNextRequest(): void {
        $admin = $this->db->createUser('boss');
        $this->db->login('boss', $admin['totp']);
        $this->db->connection()->executeStatement("UPDATE users SET is_admin = 0 WHERE username = 'boss'");
        $this->client->request('GET', '/users');
        self::assertResponseRedirects('/login');
    }
}
