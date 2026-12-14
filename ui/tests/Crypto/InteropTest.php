<?php

namespace App\Tests\Crypto;

use App\Crypto\SecretBox;
use App\Crypto\Totp;
use App\Security\PasswordHasher;
use PHPUnit\Framework\TestCase;

final class InteropTest extends TestCase
{
    private static function node(): array
    {
        return json_decode((string) file_get_contents(__DIR__.'/../fixtures/node-interop.json'), true, flags: JSON_THROW_ON_ERROR);
    }

    public function testOpensANodeBox(): void
    {
        $f = self::node();
        self::assertSame($f['plain'], SecretBox::open(base64_decode($f['key']), base64_decode($f['box'])));
    }

    public function testOpensANodeBoxWithAad(): void
    {
        $f = self::node();
        self::assertSame($f['plain'], SecretBox::open(base64_decode($f['key']), base64_decode($f['box_aad']), $f['aad']));
    }

    public function testRejectsATamperedBox(): void
    {
        $f = self::node();
        $box = base64_decode($f['box']);
        $box[strlen($box) - 1] = chr(ord($box[strlen($box) - 1]) ^ 1);
        $this->expectException(\RuntimeException::class);
        SecretBox::open(base64_decode($f['key']), $box);
    }

    public function testRoundTrip(): void
    {
        $key = random_bytes(32);
        self::assertSame('secret', SecretBox::open($key, SecretBox::seal($key, 'secret')));
    }

    public function testVerifiesANodePasswordHash(): void
    {
        $f = self::node();
        self::assertTrue(PasswordHasher::verify($f['password'], $f['hash']));
        self::assertFalse(PasswordHasher::verify('wrong', $f['hash']));
    }

    public function testHashUsesTheGatewayParameters(): void
    {
        self::assertStringStartsWith('$argon2id$v=19$m=19456,t=2,p=1$', PasswordHasher::hash('x'));
    }

    public function testComputesTheNodeTotpCode(): void
    {
        $f = self::node();
        self::assertSame($f['totp_code'], Totp::code(base64_decode($f['totp_secret']), $f['totp_time']));
        self::assertTrue(Totp::verify(base64_decode($f['totp_secret']), $f['totp_code'], $f['totp_time'] + 30));
        self::assertFalse(Totp::verify(base64_decode($f['totp_secret']), $f['totp_code'], $f['totp_time'] + 90));
    }

    public function testRfc6238Vector(): void
    {
        self::assertSame('287082', Totp::code('12345678901234567890', 59));
    }

    public function testUriMatchesTheGateway(): void
    {
        self::assertSame(
            'otpauth://totp/gw.example.com:alice?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=gw.example.com&algorithm=SHA1&digits=6&period=30',
            Totp::uri('alice', '12345678901234567890', 'https://gw.example.com'),
        );
    }
}
