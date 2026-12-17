<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\AccessRepository;
use App\Repository\UpstreamRepository;

final readonly class AccessService {
    public function __construct(
        private AccessRepository $access,
        private UpstreamRepository $upstreams,
        private TokenRevoker $revoker,
    ) {
    }

    /** @return list<array{name: string, granted: bool}> */
    public function overview(int $userId): array {
        $granted = $this->access->grants($userId);

        return array_map(static fn (string $name): array => ['name' => $name, 'granted' => in_array($name, $granted, true)], $this->upstreams->names());
    }

    /**
     * Saves the wanted grants; a removed grant signs the user out of ChatGPT.
     *
     * @param array<int|string, mixed> $wanted
     */
    public function save(int $userId, array $wanted): void {
        $wanted = array_values(array_intersect($this->upstreams->names(), array_map(strval(...), $wanted)));
        $current = $this->access->grants($userId);
        $remove = array_values(array_diff($current, $wanted));
        $this->access->change($userId, array_values(array_diff($wanted, $current)), $remove);
        if ($remove !== []) {
            $this->revoker->revokeUser($userId);
        }
    }
}
