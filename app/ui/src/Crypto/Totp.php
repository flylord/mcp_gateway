<?php

namespace App\Crypto;

/** RFC 6238 (SHA1, 30 s, 6 digits) on the raw secret bytes, as the gateway stores them. */
final class Totp {
    private const int STEP = 30;
    private const int DIGITS = 6;
    private const string ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function generateSecret(): string {
        return random_bytes(20);
    }

    public static function code(string $secret, int $time): string {
        $mac = hash_hmac('sha1', pack('J', intdiv($time, self::STEP)), $secret, true);
        $offset = ord($mac[19]) & 15;
        $word = unpack('N', substr($mac, $offset, 4));
        if ($word === false) {
            throw new \RuntimeException('Cannot read the HMAC');
        }
        $binary = $word[1] & 0x7FFFFFFF;

        return str_pad((string) ($binary % 10 ** self::DIGITS), self::DIGITS, '0', STR_PAD_LEFT);
    }

    public static function verify(string $secret, string $code, int $time): bool {
        $code = preg_replace('/\s/', '', $code) ?? '';
        if (strlen($code) !== self::DIGITS) {
            return false;
        }
        $ok = false;
        foreach ([-1, 0, 1] as $step) {
            $at = $time + $step * self::STEP;
            if ($at >= 0) {
                $ok = hash_equals(self::code($secret, $at), $code) || $ok;
            }
        }

        return $ok;
    }

    public static function uri(string $username, string $secret, string $issuer): string {
        $label = (string) parse_url($issuer, PHP_URL_HOST);
        $port = parse_url($issuer, PHP_URL_PORT);
        if ($port !== null && $port !== false) {
            $label .= ':'.$port;
        }
        $query = http_build_query([
            'secret' => self::base32($secret),
            'issuer' => $label,
            'algorithm' => 'SHA1',
            'digits' => (string) self::DIGITS,
            'period' => (string) self::STEP,
        ], '', '&', PHP_QUERY_RFC1738);

        return 'otpauth://totp/'.rawurlencode($label).':'.rawurlencode($username).'?'.$query;
    }

    private static function base32(string $data): string {
        $bits = '';
        foreach (str_split($data) as $byte) {
            $bits .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            $out .= self::ALPHABET[(int) bindec(str_pad($chunk, 5, '0'))];
        }

        return $out;
    }
}
