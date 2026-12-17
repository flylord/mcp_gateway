<?php

declare(strict_types=1);

namespace App\Crypto;

/** AES-256-GCM in the gateway's layout: iv (12 bytes), tag (16), ciphertext. */
final class SecretBox {
    private const int IV_BYTES = 12;
    private const int TAG_BYTES = 16;

    public static function seal(string $key, string $plain, ?string $aad = null): string {
        $iv = random_bytes(self::IV_BYTES);
        $tag = '';
        $body = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, $aad ?? '', self::TAG_BYTES);
        if ($body === false) {
            throw new \RuntimeException('Encryption failed');
        }

        return $iv.$tag.$body;
    }

    public static function open(string $key, string $box, ?string $aad = null): string {
        if (strlen($box) < self::IV_BYTES + self::TAG_BYTES) {
            throw new \RuntimeException('Sealed data too short');
        }
        $plain = openssl_decrypt(
            substr($box, self::IV_BYTES + self::TAG_BYTES),
            'aes-256-gcm',
            $key,
            OPENSSL_RAW_DATA,
            substr($box, 0, self::IV_BYTES),
            substr($box, self::IV_BYTES, self::TAG_BYTES),
            $aad ?? '',
        );
        if ($plain === false) {
            throw new \RuntimeException('Sealed data cannot be opened');
        }

        return $plain;
    }
}
