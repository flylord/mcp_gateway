<?php

namespace App\Security;

use App\Crypto\SecretBox;
use App\Crypto\Totp;
use App\Infrastructure\GatewayKey;
use App\Repository\UserRepository;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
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
    ) {
    }

    public function supports(Request $request): bool {
        return $request->isMethod('POST') && $request->getPathInfo() === '/login';
    }

    public function authenticate(Request $request): \Symfony\Component\Security\Http\Authenticator\Passport\SelfValidatingPassport {
        if (!$this->csrf->isTokenValid(new CsrfToken('login', (string) $request->request->get('_csrf_token')))) {
            throw new CustomUserMessageAuthenticationException('The form expired, try again.');
        }
        $username = trim((string) $request->request->get('username'));
        $password = (string) $request->request->get('password');
        $code = (string) $request->request->get('totp');
        $row = $this->users->findForLogin($username);
        if ($row === null || $row['password_hash'] === null) {
            PasswordHasher::burnTime($password);
            throw new CustomUserMessageAuthenticationException(self::INVALID);
        }
        if ((int) $row['disabled'] === 1 || (int) $row['locked'] === 1) {
            throw new CustomUserMessageAuthenticationException(self::INVALID);
        }
        $passwordOk = PasswordHasher::verify($password, $row['password_hash']);
        $totpOk = false;
        if ($row['totp_secret'] !== null) {
            try {
                $totpOk = Totp::verify(SecretBox::open($this->key->bytes, $row['totp_secret']), $code, time());
            } catch (\RuntimeException) {
                $totpOk = false;
            }
        }
        if (!$passwordOk || !$totpOk || (int) $row['is_admin'] !== 1) {
            $this->users->recordFailure((int) $row['id'], $this->lockMinutes);
            throw new CustomUserMessageAuthenticationException(self::INVALID);
        }
        $this->users->recordSuccess((int) $row['id']);

        return new SelfValidatingPassport(new UserBadge($row['username']));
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
