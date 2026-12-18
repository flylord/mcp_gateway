<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class ActivationRepository {
    public function __construct(private Connection $db) {
    }

    public function replace(int $userId, string $tokenHash, int $ttlHours): void {
        $this->db->executeStatement(
            'REPLACE INTO user_activations (user_id, token_hash, pending_totp, expires_at) VALUES (?, ?, NULL, UTC_TIMESTAMP(3) + INTERVAL ? HOUR)',
            [$userId, $tokenHash, $ttlHours],
        );
    }
}
