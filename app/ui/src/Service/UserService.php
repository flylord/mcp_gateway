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
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final readonly class UserService {
    public const string USERNAME_PATTERN = '/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/';

    public const int USERNAME_MAX_LENGTH = 64;

    public function __construct(
        private UserRepository $users,
        private TokenRevoker $revoker,
        private GatewayKey $key,
        private ActivationLinks $links,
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

    /** @return array{error: string|null, id: int|null, link: string|null} */
    public function create(string $email, bool $admin = false): array {
        $username = strtolower(trim($email));
        $error = $this->usernameError($username);
        if ($error !== null) {
            return ['error' => $error, 'id' => null, 'link' => null];
        }
        $id = $this->users->insertPending($username, $admin);

        return ['error' => null, 'id' => $id, 'link' => $this->links->issue($id)];
    }

    /**
     * For the console, where the admin creates their own account in a terminal.
     *
     * @return array{error: string|null, id: int|null, credentials: UserCredentials|null}
     */
    public function createWithSecrets(string $email, bool $admin, string $password): array {
        $username = strtolower(trim($email));
        $error = $this->usernameError($username);
        if ($error === null && strlen($password) < PasswordChangeService::MIN_LENGTH) {
            $error = 'The password must have at least '.PasswordChangeService::MIN_LENGTH.' characters.';
        }
        if ($error !== null) {
            return ['error' => $error, 'id' => null, 'credentials' => null];
        }
        $totp = Totp::generateSecret();
        $id = $this->users->insert($username, PasswordHasher::hash($password), SecretBox::seal($this->key->bytes, $totp), $admin, false);

        return ['error' => null, 'id' => $id, 'credentials' => new UserCredentials($username, $password, $this->totpUri($username, $totp))];
    }

    /** @param array<string, mixed> $user */
    public function resetPassword(array $user): string {
        $this->users->clearPassword((int) $user['id']);
        $this->revoker->revokeUser((int) $user['id']);

        return $this->links->issue((int) $user['id']);
    }

    /** @param array<string, mixed> $user */
    public function resetTotp(array $user): string {
        $this->users->clearTotp((int) $user['id']);
        $this->revoker->revokeUser((int) $user['id']);

        return $this->links->issue((int) $user['id']);
    }

    /** @param array<string, mixed> $user */
    public function newLink(array $user): string {
        return $this->links->issue((int) $user['id']);
    }

    private function usernameError(string $username): ?string {
        if (preg_match(self::USERNAME_PATTERN, $username) !== 1 || strlen($username) > self::USERNAME_MAX_LENGTH) {
            return 'The username must be an email address of at most 64 characters.';
        }
        if ($this->users->usernameExists($username)) {
            return 'A user with this username already exists.';
        }

        return null;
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

    /** The QR code of a TOTP URI drawn with block characters, for a terminal. */
    public function terminalQr(string $totpUri): string {
        return (new Builder(writer: new ConsoleWriter(), data: $totpUri, margin: 2))->build()->getString();
    }

    private function totpUri(string $username, string $totp): string {
        return Totp::uri($username, $totp, $this->publicUrl);
    }
}
