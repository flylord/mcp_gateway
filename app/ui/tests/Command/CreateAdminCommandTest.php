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

    public function testCreatesAnAdminWithTheEnteredPassword(): void {
        $this->tester->setInputs(['chosen-secret', 'chosen-secret']);
        $status = $this->tester->execute(['username' => 'boss@example.com']);
        self::assertSame(0, $status);
        $output = $this->tester->getDisplay();
        self::assertStringNotContainsString('Temporary password', $output);
        self::assertStringContainsString('otpauth://totp/', $output);
        $row = $this->db->user('boss@example.com');
        self::assertSame(1, (int) $row['is_admin']);
        self::assertSame(0, (int) $row['must_change_password']);
        self::assertTrue(password_verify('chosen-secret', (string) $row['password_hash']));
        self::assertSame(20, strlen(SecretBox::open($this->db->key(), (string) $row['totp_secret'])));
    }

    public function testTakesThePasswordFromTheOption(): void {
        self::assertSame(0, $this->tester->execute(['username' => 'boss@example.com', '--password' => 'option-secret'], ['interactive' => false]));
        self::assertTrue(password_verify('option-secret', (string) $this->db->user('boss@example.com')['password_hash']));
    }

    public function testRejectsMismatchedOrShortPasswords(): void {
        $this->tester->setInputs(['first-secret', 'other-secret']);
        self::assertSame(1, $this->tester->execute(['username' => 'boss@example.com']));
        self::assertStringContainsString('do not match', $this->tester->getDisplay());
        self::assertSame(1, $this->tester->execute(['username' => 'boss@example.com', '--password' => 'short']));
        self::assertStringContainsString('at least 8 characters', $this->tester->getDisplay());
    }

    public function testRejectsABadOrTakenUsername(): void {
        self::assertSame(1, $this->tester->execute(['username' => 'not-an-email', '--password' => 'long-enough']));
        self::assertStringContainsString('must be an email address', $this->tester->getDisplay());
        $this->tester->execute(['username' => 'boss@example.com', '--password' => 'long-enough']);
        self::assertSame(1, $this->tester->execute(['username' => 'boss@example.com', '--password' => 'long-enough']));
        self::assertStringContainsString('already exists', $this->tester->getDisplay());
    }
}
