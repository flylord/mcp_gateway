<?php

declare(strict_types=1);

namespace App\Security;

use Symfony\Component\Security\Core\User\EquatableInterface;
use Symfony\Component\Security\Core\User\UserInterface;

final readonly class AdminUser implements UserInterface, EquatableInterface {
    public function __construct(
        public int $id,
        public string $username,
        public bool $mustChangePassword,
    ) {
    }

    /** @return non-empty-string */
    public function getUserIdentifier(): string {
        if ($this->username === '') {
            throw new \LogicException('An admin always has a username.');
        }

        return $this->username;
    }

    public function getRoles(): array {
        return ['ROLE_ADMIN'];
    }

    public function isEqualTo(UserInterface $user): bool {
        return $user instanceof self && $user->id === $this->id;
    }
}
