<?php

declare(strict_types=1);

namespace App\Controller;

use App\Security\AdminUser;
use App\Service\AccessService;
use App\Service\ActivationLinks;
use App\Service\UserService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\Routing\Attribute\Route;

final class UserController extends AbstractController {
    public function __construct(
        private readonly UserService $users,
        private readonly AccessService $access,
    ) {
    }

    #[Route('/users', name: 'users', methods: ['GET'])]
    public function index(): Response {
        return $this->renderList('', [], null);
    }

    #[Route('/users/new', name: 'user_create', methods: ['POST'])]
    public function create(Request $request): Response {
        if (!$this->validCsrf($request, 'user_create')) {
            return $this->redirect('/users');
        }
        $email = trim((string) $request->request->get('email'));
        $wanted = array_keys($request->request->all('upstreams'));
        $admin = $request->request->get('role') === 'admin';
        $result = $this->users->create($email, $admin);
        if ($result['id'] === null || $result['link'] === null) {
            return $this->renderList($email, $wanted, $result['error'], Response::HTTP_UNPROCESSABLE_ENTITY, $admin);
        }
        $this->access->save($result['id'], $wanted);

        return $this->renderLink($email, $result['link'], 'Created');
    }

    /** @param list<int|string> $wanted */
    private function renderList(string $email, array $wanted, ?string $error, int $status = Response::HTTP_OK, bool $admin = false): Response {
        $upstreams = array_map(static fn (array $u): array => ['name' => $u['name'], 'granted' => in_array($u['name'], $wanted, true)], $this->access->overview(0));

        return $this->render('users/index.html.twig', [
            'users' => $this->users->list(),
            'me' => $this->me()->id,
            'form' => ['email' => $email, 'admin' => $admin, 'error' => $error, 'upstreams' => $upstreams],
        ], new Response(status: $status));
    }

    #[Route('/users/{id}/reset-password', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function resetPassword(Request $request, int $id): Response {
        $user = $this->user($id);
        if (!$this->validCsrf($request, 'user_action')) {
            return $this->redirect('/users');
        }

        return $this->renderLink((string) $user['username'], $this->users->resetPassword($user), 'Password cleared for');
    }

    #[Route('/users/{id}/reset-totp', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function resetTotp(Request $request, int $id): Response {
        $user = $this->user($id);
        if (!$this->validCsrf($request, 'user_action')) {
            return $this->redirect('/users');
        }

        return $this->renderLink((string) $user['username'], $this->users->resetTotp($user), 'TOTP cleared for');
    }

    #[Route('/users/{id}/link', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function newLink(Request $request, int $id): Response {
        $user = $this->user($id);
        if (!$this->validCsrf($request, 'user_action')) {
            return $this->redirect('/users');
        }

        return $this->renderLink((string) $user['username'], $this->users->newLink($user), 'New link for');
    }

    private function renderLink(string $username, string $link, string $heading): Response {
        return $this->render('users/link.html.twig', ['username' => strtolower(trim($username)), 'link' => $link, 'heading' => $heading, 'hours' => ActivationLinks::TTL_HOURS]);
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
            throw new \LogicException('The firewall lets only signed in users in.');
        }

        return $user;
    }
}
