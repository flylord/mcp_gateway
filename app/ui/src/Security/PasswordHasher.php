<?php

declare(strict_types=1);

namespace App\Security;

/** argon2id with the gateway's parameters, PHC string. */
final class PasswordHasher {
    public static function hash(string $password): string {
        return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]);
    }

    public static function verify(string $password, string $hash): bool {
        return password_verify($password, $hash);
    }

    /** Spends the time of a real check, so an unknown user answers as slowly as a known one. */
    public static function burnTime(string $password): void {
        password_verify($password, self::hash('dummy password for timing'));
    }

    /** Random temporary password, 18 bytes as base64url (24 characters). */
    public static function generate(): string {
        return rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
    }
}
