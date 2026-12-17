<?php

declare(strict_types=1);

namespace App\Tests\Upstream;

use App\Upstream\UpstreamInput;
use PHPUnit\Framework\TestCase;

final class UpstreamInputTest extends TestCase {
    /**
     * @param array<string, string> $over
     * @return array<string, string>
     */
    private function form(array $over = []): array {
        return $over + ['name' => 'b2b', 'type' => 'mcp', 'url' => 'https://b2b.example.com/mcp', 'auth_type' => 'bearer', 'auth_header' => '', 'auth_mode' => 'shared', 'secret' => 'tok', 'basic_user' => '', 'basic_password' => '', 'rest_config' => ''];
    }

    public function testValidSharedBearer(): void {
        $result = UpstreamInput::parse($this->form(), null, false);
        self::assertSame([], $result->errors);
        self::assertSame('b2b', $result->row['name']);
        self::assertSame('tok', $result->secret);
        self::assertNull($result->row['auth_header']);
    }

    public function testNamePattern(): void {
        self::assertArrayHasKey('name', UpstreamInput::parse($this->form(['name' => 'Bad Name']), null, false)->errors);
        self::assertArrayHasKey('name', UpstreamInput::parse($this->form(['name' => str_repeat('a', 65)]), null, false)->errors);
    }

    public function testDuplicateName(): void {
        self::assertArrayHasKey('name', UpstreamInput::parse($this->form(), null, true)->errors);
    }

    public function testUrlMustBeHttp(): void {
        self::assertArrayHasKey('url', UpstreamInput::parse($this->form(['url' => 'ftp://x']), null, false)->errors);
        self::assertArrayHasKey('url', UpstreamInput::parse($this->form(['url' => 'not a url']), null, false)->errors);
    }

    public function testApiKeyNeedsAHeaderThatIsNotReserved(): void {
        self::assertArrayHasKey('auth_header', UpstreamInput::parse($this->form(['auth_type' => 'api_key']), null, false)->errors);
        foreach (['Accept', 'content-type', 'Content-Length', 'Host', 'Cookie', 'Mcp-Session-Id', 'Mcp-Protocol-Version'] as $header) {
            self::assertArrayHasKey('auth_header', UpstreamInput::parse($this->form(['auth_type' => 'api_key', 'auth_header' => $header]), null, false)->errors, $header);
        }
        $ok = UpstreamInput::parse($this->form(['auth_type' => 'api_key', 'auth_header' => 'X-Api-Key']), null, false);
        self::assertSame([], $ok->errors);
        self::assertSame('X-Api-Key', $ok->row['auth_header']);
    }

    public function testHeaderIgnoredWithoutApiKey(): void {
        self::assertNull(UpstreamInput::parse($this->form(['auth_header' => 'X-Api-Key']), null, false)->row['auth_header']);
    }

    public function testSharedNeedsASecretOnCreate(): void {
        self::assertArrayHasKey('secret', UpstreamInput::parse($this->form(['secret' => '']), null, false)->errors);
    }

    public function testEmptySecretOnEditKeepsTheStoredOne(): void {
        $current = ['name' => 'b2b', 'auth_type' => 'bearer', 'auth_mode' => 'shared', 'secret' => 'sealed'];
        $result = UpstreamInput::parse($this->form(['secret' => '']), $current, false);
        self::assertSame([], $result->errors);
        self::assertNull($result->secret);
    }

    public function testSwitchingToSharedOrChangingAuthTypeNeedsANewSecret(): void {
        $perUser = ['name' => 'b2b', 'auth_type' => 'bearer', 'auth_mode' => 'per_user', 'secret' => null];
        self::assertArrayHasKey('secret', UpstreamInput::parse($this->form(['secret' => '']), $perUser, false)->errors);
        $bearer = ['name' => 'b2b', 'auth_type' => 'bearer', 'auth_mode' => 'shared', 'secret' => 'sealed'];
        self::assertArrayHasKey('basic_password', UpstreamInput::parse($this->form(['auth_type' => 'basic', 'secret' => '']), $bearer, false)->errors);
    }

    public function testBasicIsStoredAsUserColonPassword(): void {
        $result = UpstreamInput::parse($this->form(['auth_type' => 'basic', 'secret' => '', 'basic_user' => 'wp', 'basic_password' => 'app pass']), null, false);
        self::assertSame([], $result->errors);
        self::assertSame('wp:app pass', $result->secret);
    }

    public function testBasicUserMayNotContainAColon(): void {
        self::assertArrayHasKey('basic_user', UpstreamInput::parse($this->form(['auth_type' => 'basic', 'basic_user' => 'a:b', 'basic_password' => 'x']), null, false)->errors);
    }

    public function testPerUserTakesNoSecret(): void {
        $result = UpstreamInput::parse($this->form(['auth_mode' => 'per_user', 'secret' => 'ignored']), null, false);
        self::assertSame([], $result->errors);
        self::assertNull($result->secret);
    }

    public function testRestConfigOnlyForRest(): void {
        self::assertArrayHasKey('rest_config', UpstreamInput::parse($this->form(['rest_config' => '{"tools": []}']), null, false)->errors);
    }

    public function testRestNeedsAConfig(): void {
        self::assertArrayHasKey('rest_config', UpstreamInput::parse($this->form(['type' => 'rest']), null, false)->errors);
    }

    public function testYamlRestConfigIsStoredAsJson(): void {
        $result = UpstreamInput::parse($this->form(['type' => 'rest', 'rest_config' => "openapi:\n  spec: https://x\n  operations: [a]"]), null, false);
        self::assertSame([], $result->errors);
        self::assertSame(['openapi' => ['spec' => 'https://x', 'operations' => ['a']]], json_decode((string) $result->row['rest_config'], true));
    }

    public function testJsonRestConfigIsAccepted(): void {
        $result = UpstreamInput::parse($this->form(['type' => 'rest', 'rest_config' => '{"openapi": {"spec": {"openapi": "3.0.0"}, "operations": ["a"]}}']), null, false);
        self::assertSame([], $result->errors);
    }

    public function testSpecMustBeAUrlOrAMapping(): void {
        $result = UpstreamInput::parse($this->form(['type' => 'rest', 'rest_config' => "openapi:\n  spec: pets.yaml\n  operations: [a]"]), null, false);
        self::assertArrayHasKey('rest_config', $result->errors);
    }

    public function testOperationsMustBeAList(): void {
        $result = UpstreamInput::parse($this->form(['type' => 'rest', 'rest_config' => "openapi:\n  spec: https://x\n  operations: []"]), null, false);
        self::assertArrayHasKey('rest_config', $result->errors);
    }

    public function testInvalidYamlIsReported(): void {
        $result = UpstreamInput::parse($this->form(['type' => 'rest', 'rest_config' => "openapi: [unclosed"]), null, false);
        self::assertArrayHasKey('rest_config', $result->errors);
    }

    public function testNameOnEditComesFromTheStoredRow(): void {
        $current = ['name' => 'b2b', 'auth_type' => 'bearer', 'auth_mode' => 'shared', 'secret' => 'sealed'];
        self::assertSame('b2b', UpstreamInput::parse($this->form(['name' => 'other', 'secret' => '']), $current, false)->row['name']);
    }
}
