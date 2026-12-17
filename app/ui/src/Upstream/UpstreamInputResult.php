<?php

declare(strict_types=1);

namespace App\Upstream;

final readonly class UpstreamInputResult {
    /**
     * @param array<string, string> $errors field name to message
     * @param array<string, string|null> $row columns of the upstreams table, without secret
     * @param string|null $secret new plain shared secret, null keeps or drops the stored one
     */
    public function __construct(
        public array $errors,
        public array $row,
        public ?string $secret,
    ) {
    }
}
