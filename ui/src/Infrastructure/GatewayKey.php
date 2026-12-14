<?php

namespace App\Infrastructure;

/** The gateway's AES-256-GCM key, shared with the NestJS gateway. */
final class GatewayKey
{
    public readonly string $bytes;

    public function __construct(string $base64)
    {
        $bytes = base64_decode(trim($base64), true);
        if ($bytes === false || strlen($bytes) !== 32) {
            throw new \InvalidArgumentException('GATEWAY_ENCRYPTION_KEY must be base64 of exactly 32 bytes');
        }
        $this->bytes = $bytes;
    }
}
