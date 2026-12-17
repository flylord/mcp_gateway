<?php

namespace App\Service;

use App\Repository\TokenRepository;
use App\Repository\UpstreamRepository;

/** Revokes refresh tokens and unused codes, and bumps token_generation so access tokens die too. */
final readonly class TokenRevoker {
    public function __construct(
        private TokenRepository $tokens,
        private UpstreamRepository $upstreams,
    ) {
    }

    public function revokeUser(int $userId): void {
        $this->tokens->revokeUsers([$userId]);
    }

    public function revokeUsersOfUpstream(string $name): void {
        $this->tokens->revokeUsers($this->upstreams->userIdsWithAccess($name));
    }
}
