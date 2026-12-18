<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\TokenRepository;

/** Revokes refresh tokens and unused codes, and bumps token_generation so access tokens die too. */
final readonly class TokenRevoker {
    public function __construct(private TokenRepository $tokens) {
    }

    public function revokeUser(int $userId): void {
        $this->tokens->revokeUsers([$userId]);
    }
}
