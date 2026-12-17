<?php

require __DIR__.'/../vendor/autoload.php';

use App\Crypto\SecretBox;
use App\Security\PasswordHasher;

$key = random_bytes(32);
$plain = 'php secret';
$password = 'php password';
file_put_contents(__DIR__.'/../../gateway/api/test/fixtures/php-interop.json', json_encode([
    'key' => base64_encode($key),
    'plain' => $plain,
    'box' => base64_encode(SecretBox::seal($key, $plain)),
    'password' => $password,
    'hash' => PasswordHasher::hash($password),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
