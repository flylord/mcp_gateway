<?php

namespace App\Service;

use App\Crypto\SecretBox;
use App\Infrastructure\GatewayKey;
use App\Repository\ConnectionLogRepository;
use App\Repository\UpstreamRepository;
use App\Upstream\UpstreamInput;
use App\Upstream\UpstreamInputResult;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final readonly class UpstreamService {
    public function __construct(
        private UpstreamRepository $upstreams,
        private ConnectionLogRepository $logs,
        private GatewayKey $key,
        #[Autowire('%gateway.public_url%')] private string $publicUrl,
    ) {
    }

    public function chatGptUrl(string $name): string {
        return rtrim($this->publicUrl, '/').'/mcp/'.$name;
    }

    /** @return list<array<string, mixed>> */
    public function list(int $ownerId): array {
        return array_map(fn (array $row): array => $row + ['chatgpt_url' => $this->chatGptUrl($row['name'])], $this->upstreams->ownedBy($ownerId));
    }

    /** @return array<string, mixed>|null */
    public function find(string $name, int $ownerId): ?array {
        return $this->upstreams->findOwned($name, $ownerId);
    }

    /** @param array<string, mixed> $form */
    public function create(array $form, int $ownerId): UpstreamInputResult {
        $name = trim((string) ($form['name'] ?? ''));
        $result = UpstreamInput::parse($form, null, $this->upstreams->exists($name));
        if ($result->errors === []) {
            $this->upstreams->insert($result->row, $ownerId, $this->seal($result->secret));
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
        $this->upstreams->update($current['name'], $result->row, $this->seal($result->secret));

        return $result;
    }

    public function delete(string $name): void {
        $this->upstreams->delete($name);
        $this->logs->deleteFor($name);
    }

    private function seal(?string $secret): ?string {
        if ($secret === null) {
            return null;
        }

        return SecretBox::seal($this->key->bytes, $secret);
    }
}
