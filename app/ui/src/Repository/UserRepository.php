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

    /** @return list<array<string, mixed>> */
    public function all(): array {
        return $this->db->fetchAllAssociative(
            'SELECT u.id, u.username, u.is_admin, u.disabled, u.must_change_password, u.failed_logins,
                    (u.locked_until IS NOT NULL AND u.locked_until > NOW(3)) AS locked,
                    (u.password_hash IS NULL OR u.totp_secret IS NULL) AS pending,
                    NOT EXISTS (SELECT 1 FROM user_activations a WHERE a.user_id = u.id AND a.expires_at > UTC_TIMESTAMP(3)) AS link_expired,
                    (SELECT GROUP_CONCAT(g.upstream_name ORDER BY g.upstream_name SEPARATOR \', \') FROM user_upstreams g WHERE g.user_id = u.id) AS upstreams
             FROM users u ORDER BY u.username',
        );
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array {
        $row = $this->db->fetchAssociative('SELECT id, username, is_admin, disabled FROM users WHERE id = ?', [$id]);

        return $row ?: null;
    }

    public function usernameExists(string $username): bool {
        return $this->db->fetchOne('SELECT 1 FROM users WHERE username = ?', [$username]) !== false;
    }

    public function insert(string $username, string $passwordHash, string $sealedTotp, bool $admin = false, bool $mustChangePassword = true): int {
        $this->db->insert('users', [
            'username' => $username,
            'password_hash' => $passwordHash,
            'totp_secret' => $sealedTotp,
            'must_change_password' => (int) $mustChangePassword,
            'is_admin' => (int) $admin,
        ]);

        return (int) $this->db->lastInsertId();
    }

    public function insertPending(string $username, bool $admin): int {
        $this->db->insert('users', ['username' => $username, 'password_hash' => null, 'totp_secret' => null, 'must_change_password' => 0, 'is_admin' => (int) $admin]);

        return (int) $this->db->lastInsertId();
    }

    public function clearPassword(int $id): void {
        $this->db->executeStatement('UPDATE users SET password_hash = NULL, must_change_password = 0, failed_logins = 0, locked_until = NULL WHERE id = ?', [$id]);
    }

    public function clearTotp(int $id): void {
        $this->db->executeStatement('UPDATE users SET totp_secret = NULL WHERE id = ?', [$id]);
    }

    public function setTemporaryPassword(int $id, string $passwordHash): void {
        $this->db->executeStatement('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [$passwordHash, $id]);
    }

    public function setTotp(int $id, string $sealedTotp): void {
        $this->db->executeStatement('UPDATE users SET totp_secret = ? WHERE id = ?', [$sealedTotp, $id]);
    }

    public function unlock(int $id): void {
        $this->db->executeStatement('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [$id]);
    }

    public function setDisabled(int $id, bool $disabled): void {
        $this->db->executeStatement('UPDATE users SET disabled = ? WHERE id = ?', [(int) $disabled, $id]);
    }
}
