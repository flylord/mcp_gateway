<?php

declare(strict_types=1);

namespace App\Service;

use App\Crypto\SecretBox;
use App\Crypto\Totp;
use App\Infrastructure\GatewayKey;
use App\Repository\UserRepository;
use App\Security\PasswordHasher;
use Endroid\QrCode\Builder\Builder;
use Endroid\QrCode\Writer\ConsoleWriter;
use Endroid\QrCode\Writer\SvgWriter;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final readonly class UserService {
    public const string USERNAME_PATTERN = '/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/';

    public const int USERNAME_MAX_LENGTH = 64;

    public function __construct(
        private UserRepository $users,
        private TokenRevoker $revoker,
        private GatewayKey $key,
        #[Autowire('%gateway.public_url%')] private string $publicUrl,
    ) {
    }

    /** @return list<array<string, mixed>> */
    public function list(): array {
        return $this->users->all();
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array {
        return $this->users->find($id);
    }

    /** @return array{error: string|null, credentials: UserCredentials|null} */
    public function create(string $email, bool $admin = false): array {
        $username = strtolower(trim($email));
        if (preg_match(self::USERNAME_PATTERN, $username) !== 1 || strlen($username) > self::USERNAME_MAX_LENGTH) {
            return ['error' => 'The username must be an email address of at most 64 characters.', 'credentials' => null];
        }
        if ($this->users->usernameExists($username)) {
            return ['error' => 'A user with this username already exists.', 'credentials' => null];
        }
        $password = PasswordHasher::generate();
        $totp = Totp::generateSecret();
        $this->users->insert($username, PasswordHasher::hash($password), SecretBox::seal($this->key->bytes, $totp), $admin);

        return ['error' => null, 'credentials' => new UserCredentials($username, $password, $this->totpUri($username, $totp), $this->qr($username, $totp))];
    }

    /** @param array<string, mixed> $user */
    public function resetPassword(array $user): UserCredentials {
        $password = PasswordHasher::generate();
        $this->users->setTemporaryPassword((int) $user['id'], PasswordHasher::hash($password));
        $this->revoker->revokeUser((int) $user['id']);

        return new UserCredentials((string) $user['username'], $password, null, null);
    }

    /** @param array<string, mixed> $user */
    public function resetTotp(array $user): UserCredentials {
        $username = (string) $user['username'];
        $totp = Totp::generateSecret();
        $this->users->setTotp((int) $user['id'], SecretBox::seal($this->key->bytes, $totp));
        $this->revoker->revokeUser((int) $user['id']);

        return new UserCredentials($username, null, $this->totpUri($username, $totp), $this->qr($username, $totp));
    }

    public function unlock(int $id): void {
        $this->users->unlock($id);
    }

    /** Returns an error, or null when done. */
    public function setDisabled(int $id, bool $disabled, int $actorId): ?string {
        if ($disabled && $id === $actorId) {
            return 'You cannot disable yourself.';
        }
        $this->users->setDisabled($id, $disabled);
        if ($disabled) {
            $this->revoker->revokeUser($id);
        }

        return null;
    }

    /**
     * Returns an error, or null when done.
     *
     * @param array<string, mixed> $user
     */
    public function toggleAdmin(array $user, int $actorId): ?string {
        if ((int) $user['id'] === $actorId) {
            return 'You cannot remove your own admin rights.';
        }
        $this->users->setAdmin((int) $user['id'], (int) $user['is_admin'] !== 1);

        return null;
    }

    /** The QR code of a TOTP URI drawn with block characters, for a terminal. */
    public function terminalQr(string $totpUri): string {
        return (new Builder(writer: new ConsoleWriter(), data: $totpUri, margin: 2))->build()->getString();
    }

    private function totpUri(string $username, string $totp): string {
        return Totp::uri($username, $totp, $this->publicUrl);
    }

    private function qr(string $username, string $totp): string {
        return (new Builder(writer: new SvgWriter(), data: $this->totpUri($username, $totp), size: 240, margin: 8))->build()->getDataUri();
    }
}
