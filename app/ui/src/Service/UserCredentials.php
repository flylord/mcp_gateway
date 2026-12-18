<?php

declare(strict_types=1);

namespace App\Service;

/** Secrets printed once in the terminal of the admin who created their own account. */
final readonly class UserCredentials {
    public function __construct(
        public string $username,
        public ?string $password,
        public string $totpUri,
    ) {
    }
}
