<?php

namespace App\Security;

use App\Crypto\SecretBox;
use App\Crypto\Totp;
use App\Infrastructure\GatewayKey;
use App\Repository\UserRepository;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\DependencyInjection\Attribute\Target;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\Session\FlashBagAwareSessionInterface;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\AuthenticationException;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAuthenticationException;
use Symfony\Component\Security\Csrf\CsrfToken;
use Symfony\Component\Security\Csrf\CsrfTokenManagerInterface;
use Symfony\Component\Security\Http\Authenticator\AbstractAuthenticator;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;
use Symfony\Component\Security\Http\Authenticator\Passport\Passport;
use Symfony\Component\Security\Http\Authenticator\Passport\SelfValidatingPassport;

/** Username, password and TOTP for enabled admins; every failure counts toward the lockout. */
final class AdminAuthenticator extends AbstractAuthenticator {
    public const string INVALID = 'Invalid username, password or code.';

    public function __construct(
        private readonly UserRepository $users,
        private readonly GatewayKey $key,
        private readonly CsrfTokenManagerInterface $csrf,
        #[Autowire('%gateway.lock_minutes%')] private readonly int $lockMinutes,
        #[Target('login')] private readonly LoggerInterface $logger,
    ) {
    }

    public function supports(Request $request): bool {
        return $request->isMethod('POST') && $request->getPathInfo() === '/login';
    }

    public function authenticate(Request $request): SelfValidatingPassport {
        $username = trim((string) $request->request->get('username'));
        $context = ['username' => $username, 'ip' => $request->getClientIp(), 'user_agent' => (string) $request->headers->get('User-Agent')];
        try {
            return $this->check($request, $username, $context);
        } catch (AuthenticationException $e) {
            throw $e;
        } catch (\Throwable $e) {
            $this->logger->error('Admin login error: {error}', $context + ['error' => $e->getMessage(), 'exception' => $e]);
            throw $e;
        }
    }

    /** @param array<string, mixed> $context */
    private function check(Request $request, string $username, array $context): SelfValidatingPassport {
        if (!$this->csrf->isTokenValid(new CsrfToken('login', (string) $request->request->get('_csrf_token')))) {
            $this->fail('expired CSRF token', $context, 'The form expired, try again.');
        }
        $password = (string) $request->request->get('password');
        $code = (string) $request->request->get('totp');
        $row = $this->users->findForLogin($username);
        if ($row === null) {
            PasswordHasher::burnTime($password);
            $this->fail('unknown user', $context);
        }
        $context['user_id'] = (int) $row['id'];
        if ($row['password_hash'] === null) {
            PasswordHasher::burnTime($password);
            $this->fail('account awaiting activation', $context);
        }
        if ((int) $row['disabled'] === 1) {
            $this->fail('account disabled', $context);
        }
        if ((int) $row['locked'] === 1) {
            $this->fail('account locked', $context);
        }
        $passwordOk = PasswordHasher::verify($password, $row['password_hash']);
        $totpOk = false;
        if ($row['totp_secret'] !== null) {
            try {
                $totpOk = Totp::verify(SecretBox::open($this->key->bytes, $row['totp_secret']), $code, time());
            } catch (\RuntimeException $e) {
                $this->logger->error('Admin login error: TOTP secret cannot be decrypted: {error}', $context + ['error' => $e->getMessage()]);
            }
        }
        $reason = match (true) {
            !$passwordOk => 'wrong password',
            !$totpOk => 'wrong TOTP code',
            (int) $row['is_admin'] !== 1 => 'not an admin',
            default => null,
        };
        if ($reason !== null) {
            $this->users->recordFailure((int) $row['id'], $this->lockMinutes);
            $this->fail($reason, $context);
        }
        $this->users->recordSuccess((int) $row['id']);
        $this->logger->info('Admin login succeeded for {username}', $context);

        return new SelfValidatingPassport(new UserBadge($row['username']));
    }

    /** @param array<string, mixed> $context */
    private function fail(string $reason, array $context, string $message = self::INVALID): never {
        $this->logger->warning('Admin login failed for {username}: {reason}', $context + ['reason' => $reason]);
        throw new CustomUserMessageAuthenticationException($message);
    }

    public function onAuthenticationSuccess(Request $request, TokenInterface $token, string $firewallName): \Symfony\Component\HttpFoundation\RedirectResponse {
        $user = $token->getUser();

        return new RedirectResponse($user instanceof AdminUser && $user->mustChangePassword ? '/password' : '/upstreams');
    }

    public function onAuthenticationFailure(Request $request, AuthenticationException $exception): \Symfony\Component\HttpFoundation\RedirectResponse {
        $session = $request->getSession();
        if (!$session instanceof FlashBagAwareSessionInterface) {
            throw new \LogicException('The session has no flash bag.');
        }
        $session->getFlashBag()->add('error', strtr($exception->getMessageKey(), $exception->getMessageData()));

        return new RedirectResponse('/login');
    }
}
