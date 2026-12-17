<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Crypto\SecretBox;
use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class CreateAdminCommandTest extends WebTestCase {
    private Db $db;

    private CommandTester $tester;

    protected function setUp(): void {
        $client = self::createClient();
        $this->db = new Db($client);
        $this->db->reset();
        $kernel = self::$kernel;
        self::assertNotNull($kernel);
        $application = new Application($kernel);
        $this->tester = new CommandTester($application->find('app:admin:create'));
    }

    public function testCreatesAnAdminAndPrintsCredentials(): void {
        $status = $this->tester->execute(['username' => 'boss@example.com']);
        self::assertSame(0, $status);
        $output = $this->tester->getDisplay();
        $password = preg_match('/Temporary password: (\S{24})/', $output, $match) === 1 ? $match[1] : '';
        self::assertSame(24, strlen($password));
        self::assertStringContainsString('otpauth://totp/', $output);
        $row = $this->db->user('boss@example.com');
        self::assertSame(1, (int) $row['is_admin']);
        self::assertSame(1, (int) $row['must_change_password']);
        self::assertTrue(password_verify($password, (string) $row['password_hash']));
        self::assertSame(20, strlen(SecretBox::open($this->db->key(), (string) $row['totp_secret'])));
    }

    public function testRejectsABadOrTakenUsername(): void {
        self::assertSame(1, $this->tester->execute(['username' => 'not-an-email']));
        self::assertStringContainsString('must be an email address', $this->tester->getDisplay());
        $this->tester->execute(['username' => 'boss@example.com']);
        self::assertSame(1, $this->tester->execute(['username' => 'boss@example.com']));
        self::assertStringContainsString('already exists', $this->tester->getDisplay());
    }
}
