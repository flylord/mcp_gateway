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
        public bool $isAdmin,
    ) {
    }

    /** @return non-empty-string */
    public function getUserIdentifier(): string {
        if ($this->username === '') {
            throw new \LogicException('A user always has a username.');
        }

        return $this->username;
    }

    public function getRoles(): array {
        return $this->isAdmin ? ['ROLE_USER', 'ROLE_ADMIN'] : ['ROLE_USER'];
    }

    public function isEqualTo(UserInterface $user): bool {
        return $user instanceof self && $user->id === $this->id && $user->isAdmin === $this->isAdmin;
    }
}
