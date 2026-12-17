<?php

declare(strict_types=1);

namespace App\Controller;

use App\Security\AdminUser;
use App\Service\PasswordChangeService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

final class SecurityController extends AbstractController {
    #[Route('/login', name: 'login', methods: ['GET', 'POST'])]
    public function login(): Response {
        if ($this->getUser() instanceof \Symfony\Component\Security\Core\User\UserInterface) {
            return $this->redirect('/upstreams');
        }

        return $this->render('security/login.html.twig');
    }

    #[Route('/logout', name: 'logout', methods: ['GET'])]
    public function logout(): never {
        throw new \LogicException('Handled by the firewall.');
    }

    #[Route('/password', name: 'password', methods: ['GET', 'POST'])]
    public function password(Request $request, PasswordChangeService $passwords): Response {
        $user = $this->getUser();
        if (!$user instanceof AdminUser) {
            return $this->redirect('/login');
        }
        if (!$request->isMethod('POST')) {
            return $this->render('security/password.html.twig');
        }
        if (!$this->isCsrfTokenValid('password', (string) $request->request->get('_csrf_token'))) {
            $this->addFlash('error', 'The form expired, try again.');

            return $this->redirect('/password');
        }
        $error = $passwords->change($user->id, (string) $request->request->get('password'), (string) $request->request->get('confirm'));
        if ($error !== null) {
            $this->addFlash('error', $error);

            return $this->redirect('/password');
        }
        $this->addFlash('success', 'Password changed.');

        return $this->redirect('/upstreams');
    }
}
