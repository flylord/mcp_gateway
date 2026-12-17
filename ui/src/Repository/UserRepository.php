<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class UserRepository {
    public const int MAX_FAILED_LOGINS = 5;

    public function __construct(private Connection $db) {
    }

    /** @return array<string, mixed>|null */
    public function findForLogin(string $username): ?array {
        $row = $this->db->fetchAssociative(
            'SELECT id, username, password_hash, totp_secret, is_admin, disabled, must_change_password,
                    (locked_until IS NOT NULL AND locked_until > NOW(3)) AS locked
             FROM users WHERE username = ?',
            [$username],
        );

        return $row ?: null;
    }

    /** @return array<string, mixed>|null */
    public function findActiveAdmin(string $username): ?array {
        $row = $this->db->fetchAssociative(
            'SELECT id, username, must_change_password FROM users WHERE username = ? AND is_admin = 1 AND disabled = 0',
            [$username],
        );

        return $row ?: null;
    }

    public function recordFailure(int $id, int $lockMinutes): void {
        $this->db->executeStatement(
            'UPDATE users SET
               failed_logins = IF(locked_until IS NOT NULL AND locked_until <= NOW(3), 0, failed_logins) + 1,
               locked_until = IF(failed_logins >= ?, NOW(3) + INTERVAL ? MINUTE, NULL)
             WHERE id = ?',
            [self::MAX_FAILED_LOGINS, $lockMinutes, $id],
        );
    }

    public function recordSuccess(int $id): void {
        $this->db->executeStatement('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [$id]);
    }

    public function changePassword(int $id, string $passwordHash): void {
        $this->db->executeStatement('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [$passwordHash, $id]);
    }

    public function passwordHash(int $id): ?string {
        $hash = $this->db->fetchOne('SELECT password_hash FROM users WHERE id = ?', [$id]);

        return $hash === false ? null : (string) $hash;
    }
}
