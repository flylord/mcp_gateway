<?php

namespace App\Service;

use App\Crypto\SecretBox;
use App\Infrastructure\GatewayKey;
use App\Repository\UpstreamRepository;
use App\Upstream\UpstreamInput;
use App\Upstream\UpstreamInputResult;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final readonly class UpstreamService {
    public function __construct(
        private UpstreamRepository $upstreams,
        private TokenRevoker $revoker,
        private GatewayKey $key,
        #[Autowire('%gateway.public_url%')] private string $publicUrl,
    ) {
    }

    public function chatGptUrl(string $name): string {
        return rtrim($this->publicUrl, '/').'/mcp/'.$name;
    }

    /** @return list<array<string, mixed>> */
    public function list(): array {
        return array_map(fn (array $row): array => $row + ['chatgpt_url' => $this->chatGptUrl($row['name'])], $this->upstreams->all());
    }

    /** @return array<string, mixed>|null */
    public function find(string $name): ?array {
        return $this->upstreams->find($name);
    }

    /** @param array<string, mixed> $form */
    public function create(array $form): UpstreamInputResult {
        $name = trim((string) ($form['name'] ?? ''));
        $result = UpstreamInput::parse($form, null, $this->upstreams->find($name) !== null);
        if ($result->errors === []) {
            $this->upstreams->insert($result->row, $this->seal($result->secret));
        }

        return $result;
    }

    /**
     * @param array<string, mixed> $current
     * @param array<string, mixed> $form
     */
    public function update(array $current, array $form): UpstreamInputResult {
        $result = UpstreamInput::parse($form, $current, false);
        if ($result->errors !== []) {
            return $result;
        }
        $perUser = $result->row['auth_mode'] === 'per_user';
        $dropCredentials = !$perUser || $result->row['auth_type'] !== $current['auth_type'];
        $this->upstreams->update($current['name'], $result->row, $this->seal($result->secret), $perUser, $dropCredentials);

        return $result;
    }

    public function delete(string $name): void {
        $this->upstreams->transactional(function () use ($name): void {
            $this->revoker->revokeUsersOfUpstream($name);
            $this->upstreams->delete($name);
        });
    }

    private function seal(?string $secret): ?string {
        if ($secret === null) {
            return null;
        }

        return SecretBox::seal($this->key->bytes, $secret);
    }
}
