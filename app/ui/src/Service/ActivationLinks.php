<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\ActivationRepository;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/** One time links where a user sets the password and TOTP the admin cleared; the gateway serves them. */
final readonly class ActivationLinks {
    public const int TTL_HOURS = 72;

    public function __construct(
        private ActivationRepository $activations,
        #[Autowire('%gateway.public_url%')] private string $publicUrl,
    ) {
    }

    public function issue(int $userId): string {
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $this->activations->replace($userId, hash('sha256', $token), self::TTL_HOURS);

        return rtrim($this->publicUrl, '/').'/activate/'.$token;
    }
}
