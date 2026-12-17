<?php

declare(strict_types=1);

namespace App\Service;

/** Secrets shown to the admin once, right after they are made. */
final readonly class UserCredentials {
    public function __construct(
        public string $username,
        public ?string $password,
        public ?string $totpUri,
        public ?string $qrDataUri,
    ) {
    }
}
