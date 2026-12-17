<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\UserRepository;
use App\Security\PasswordHasher;

final readonly class PasswordChangeService {
    public const int MIN_LENGTH = 12;

    public function __construct(private UserRepository $users) {
    }

    /** Returns the error to show, or null when the password was changed. */
    public function change(int $userId, string $password, string $confirm): ?string {
        $error = match (true) {
            strlen($password) < self::MIN_LENGTH => 'The new password must have at least '.self::MIN_LENGTH.' characters.',
            $password !== $confirm => 'The two passwords do not match.',
            PasswordHasher::verify($password, (string) $this->users->passwordHash($userId)) => 'The new password must differ from the current one.',
            default => null,
        };
        if ($error === null) {
            $this->users->changePassword($userId, PasswordHasher::hash($password));
        }

        return $error;
    }
}
