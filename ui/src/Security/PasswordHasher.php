<?php

namespace App\Security;

/** argon2id with the gateway's parameters, PHC string. */
final class PasswordHasher
{
    public static function hash(string $password): string
    {
        return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]);
    }

    public static function verify(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    /** Random temporary password, 18 bytes as base64url (24 characters). */
    public static function generate(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
    }
}
