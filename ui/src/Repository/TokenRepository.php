<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

final readonly class TokenRepository {
    public function __construct(private Connection $db) {
    }

    /** @param list<int> $userIds */
    public function revokeUsers(array $userIds): void {
        if ($userIds === []) {
            return;
        }
        $types = [ArrayParameterType::INTEGER];
        $this->db->transactional(function (Connection $db) use ($userIds, $types): void {
            $db->executeStatement('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE revoked_at IS NULL AND user_id IN (?)', [$userIds], $types);
            $db->executeStatement('DELETE FROM auth_codes WHERE used_at IS NULL AND user_id IN (?)', [$userIds], $types);
            $db->executeStatement('UPDATE users SET token_generation = token_generation + 1 WHERE id IN (?)', [$userIds], $types);
        });
    }
}
