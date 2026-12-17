<?php

declare(strict_types=1);

namespace App\Security;

use Symfony\Bundle\SecurityBundle\Security;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Event\RequestEvent;

#[AsEventListener(priority: 0)]
final readonly class MustChangePasswordSubscriber {
    public function __construct(private Security $security) {
    }

    public function __invoke(RequestEvent $event): void {
        $user = $this->security->getUser();
        $path = $event->getRequest()->getPathInfo();
        if ($event->isMainRequest() && $user instanceof AdminUser && $user->mustChangePassword && !in_array($path, ['/password', '/logout'], true)) {
            $event->setResponse(new RedirectResponse('/password'));
        }
    }
}
