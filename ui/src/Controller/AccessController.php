<?php

declare(strict_types=1);

namespace App\Controller;

use App\Service\AccessService;
use App\Service\UserService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\Routing\Attribute\Route;

final class AccessController extends AbstractController {
    public function __construct(
        private readonly AccessService $access,
        private readonly UserService $users,
    ) {
    }

    #[Route('/users/{id}/access', name: 'user_access', requirements: ['id' => '\d+'], methods: ['GET', 'POST'])]
    public function edit(Request $request, int $id): Response {
        $user = $this->users->find($id);
        if ($user === null) {
            throw new NotFoundHttpException();
        }
        if (!$request->isMethod('POST')) {
            return $this->render('access/edit.html.twig', ['user' => $user, 'upstreams' => $this->access->overview($id)]);
        }
        if (!$this->isCsrfTokenValid('access', (string) $request->request->get('_csrf_token'))) {
            $this->addFlash('error', 'The form expired, try again.');

            return $this->redirect(sprintf('/users/%d/access', $id));
        }
        $this->access->save($id, array_keys($request->request->all('upstreams')));
        $this->addFlash('success', 'Saved access of '.$user['username'].'.');

        return $this->redirect('/users');
    }
}
