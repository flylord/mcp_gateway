<?php

declare(strict_types=1);

namespace App\Controller;

use App\Security\AdminUser;
use App\Service\UserService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\Routing\Attribute\Route;

final class UserController extends AbstractController {
    public function __construct(private readonly UserService $users) {
    }

    #[Route('/users', name: 'users', methods: ['GET'])]
    public function index(): Response {
        return $this->render('users/index.html.twig', ['users' => $this->users->list(), 'me' => $this->me()->id]);
    }

    #[Route('/users', name: 'user_create', methods: ['POST'])]
    public function create(Request $request): Response {
        if (!$this->validCsrf($request, 'user_create')) {
            return $this->redirect('/users');
        }
        $result = $this->users->create(trim((string) $request->request->get('new_user_email')));
        if ($result['error'] !== null) {
            $this->addFlash('error', $result['error']);

            return $this->redirect('/users');
        }

        return $this->render('users/credentials.html.twig', ['credentials' => $result['credentials'], 'created' => true]);
    }

    #[Route('/users/{id}/reset-password', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function resetPassword(Request $request, int $id): Response {
        $user = $this->user($id);
        if (!$this->validCsrf($request, 'user_action')) {
            return $this->redirect('/users');
        }

        return $this->render('users/credentials.html.twig', ['credentials' => $this->users->resetPassword($user), 'created' => false]);
    }

    #[Route('/users/{id}/reset-totp', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function resetTotp(Request $request, int $id): Response {
        $user = $this->user($id);
        if (!$this->validCsrf($request, 'user_action')) {
            return $this->redirect('/users');
        }

        return $this->render('users/credentials.html.twig', ['credentials' => $this->users->resetTotp($user), 'created' => false]);
    }

    #[Route('/users/{id}/unlock', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function unlock(Request $request, int $id): \Symfony\Component\HttpFoundation\RedirectResponse {
        $user = $this->user($id);
        if ($this->validCsrf($request, 'user_action')) {
            $this->users->unlock($id);
            $this->addFlash('success', 'Unlocked '.$user['username'].'.');
        }

        return $this->redirect('/users');
    }

    #[Route('/users/{id}/disable', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function disable(Request $request, int $id): \Symfony\Component\HttpFoundation\RedirectResponse {
        return $this->setDisabled($request, $id, true);
    }

    #[Route('/users/{id}/enable', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function enable(Request $request, int $id): \Symfony\Component\HttpFoundation\RedirectResponse {
        return $this->setDisabled($request, $id, false);
    }

    #[Route('/users/{id}/admin', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function toggleAdmin(Request $request, int $id): \Symfony\Component\HttpFoundation\RedirectResponse {
        $user = $this->user($id);
        if ($this->validCsrf($request, 'user_action')) {
            $error = $this->users->toggleAdmin($user, $this->me()->id);
            $this->addFlash($error === null ? 'success' : 'error', $error ?? 'Changed admin rights of '.$user['username'].'.');
        }

        return $this->redirect('/users');
    }

    private function setDisabled(Request $request, int $id, bool $disabled): \Symfony\Component\HttpFoundation\RedirectResponse {
        $user = $this->user($id);
        if ($this->validCsrf($request, 'user_action')) {
            $error = $this->users->setDisabled($id, $disabled, $this->me()->id);
            $done = ($disabled ? 'Disabled ' : 'Enabled ').$user['username'].'.';
            $this->addFlash($error === null ? 'success' : 'error', $error ?? $done);
        }

        return $this->redirect('/users');
    }

    private function validCsrf(Request $request, string $id): bool {
        if ($this->isCsrfTokenValid($id, (string) $request->request->get('_csrf_token'))) {
            return true;
        }
        $this->addFlash('error', 'The form expired, try again.');

        return false;
    }

    /** @return array<string, mixed> */
    private function user(int $id): array {
        $user = $this->users->find($id);
        if ($user === null) {
            throw new NotFoundHttpException();
        }

        return $user;
    }

    private function me(): AdminUser {
        $user = $this->getUser();
        if (!$user instanceof AdminUser) {
            throw new \LogicException('The firewall lets only admins in.');
        }

        return $user;
    }
}
