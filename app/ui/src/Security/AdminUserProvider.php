<?php

namespace App\Security;

use App\Repository\UserRepository;
use Symfony\Component\Security\Core\Exception\UnsupportedUserException;
use Symfony\Component\Security\Core\Exception\UserNotFoundException;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Security\Core\User\UserProviderInterface;

/** Loads only enabled admins, on every request, so a disabled or demoted admin is signed out. */
/** @implements UserProviderInterface<AdminUser> */
final readonly class AdminUserProvider implements UserProviderInterface {
    public function __construct(private UserRepository $users) {
    }

    public function loadUserByIdentifier(string $identifier): AdminUser {
        $row = $this->users->findActiveAdmin($identifier);
        if ($row === null) {
            throw new UserNotFoundException();
        }

        return new AdminUser((int) $row['id'], $row['username'], (int) $row['must_change_password'] === 1);
    }

    public function refreshUser(UserInterface $user): AdminUser {
        if (!$user instanceof AdminUser) {
            throw new UnsupportedUserException();
        }

        return $this->loadUserByIdentifier($user->username);
    }

    public function supportsClass(string $class): bool {
        return $class === AdminUser::class;
    }
}
