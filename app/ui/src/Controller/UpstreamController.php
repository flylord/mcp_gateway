<?php

namespace App\Controller;

use App\Security\AdminUser;
use App\Service\ConnectionLogService;
use App\Service\UpstreamService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\Routing\Attribute\Route;

final class UpstreamController extends AbstractController {
    public function __construct(private readonly UpstreamService $upstreams, private readonly ConnectionLogService $logs) {
    }

    #[Route('/upstreams', name: 'upstreams', methods: ['GET'])]
    public function index(): Response {
        return $this->render('upstreams/index.html.twig', ['upstreams' => $this->upstreams->list($this->me()->id)]);
    }

    #[Route('/upstreams/new', name: 'upstream_new', methods: ['GET', 'POST'])]
    public function new(Request $request): Response {
        $form = $request->request->all();
        if (!$request->isMethod('POST')) {
            return $this->renderForm(null, ['type' => 'mcp', 'auth_type' => 'bearer'], []);
        }
        if (!$this->isCsrfTokenValid('upstream', (string) $request->request->get('_csrf_token'))) {
            return $this->renderForm(null, $form, ['form' => 'The form expired, try again.']);
        }
        $result = $this->upstreams->create($form, $this->me()->id);
        if ($result->errors !== []) {
            return $this->renderForm(null, $form, $result->errors);
        }

        return $this->saved((string) $result->row['name']);
    }

    #[Route('/upstreams/{name}/edit', name: 'upstream_edit', methods: ['GET', 'POST'])]
    public function edit(Request $request, string $name): Response {
        $current = $this->current($name);
        if (!$request->isMethod('POST')) {
            return $this->renderForm($current, $current, []);
        }
        $form = $request->request->all();
        if (!$this->isCsrfTokenValid('upstream', (string) $request->request->get('_csrf_token'))) {
            return $this->renderForm($current, $form, ['form' => 'The form expired, try again.']);
        }
        $result = $this->upstreams->update($current, $form);
        if ($result->errors !== []) {
            return $this->renderForm($current, $form, $result->errors);
        }

        return $this->saved($name);
    }

    #[Route('/upstreams/{name}/logs', name: 'upstream_logs', methods: ['GET'])]
    public function logs(Request $request, string $name): Response {
        $this->current($name);
        $page = min(max(1, $request->query->getInt('page', 1)), ConnectionLogService::MAX_PAGE);
        $problems = $request->query->getBoolean('problems');

        return $this->render('upstreams/logs.html.twig', [
            'name' => $name,
            'page' => $page,
            'problems' => $problems,
        ] + $this->logs->page($name, $page, $problems));
    }

    #[Route('/upstreams/{name}/delete', name: 'upstream_delete', methods: ['POST'])]
    public function delete(Request $request, string $name): \Symfony\Component\HttpFoundation\RedirectResponse {
        $this->current($name);
        if (!$this->isCsrfTokenValid('upstream_delete', (string) $request->request->get('_csrf_token'))) {
            $this->addFlash('error', 'The form expired, try again.');

            return $this->redirect('/upstreams/'.$name.'/edit');
        }
        $this->upstreams->delete($name);
        $this->addFlash('success', 'Deleted '.$name.'.');

        return $this->redirect('/upstreams');
    }

    /** @return array<string, mixed> */
    private function current(string $name): array {
        $current = $this->upstreams->find($name, $this->me()->id);
        if ($current === null) {
            throw new NotFoundHttpException();
        }

        return $current;
    }

    private function me(): AdminUser {
        $user = $this->getUser();
        if (!$user instanceof AdminUser) {
            throw new \LogicException('The firewall lets only signed in users in.');
        }

        return $user;
    }

    private function saved(string $name): \Symfony\Component\HttpFoundation\RedirectResponse {
        $this->addFlash('success', 'Saved '.$name.'. ChatGPT connector URL: '.$this->upstreams->chatGptUrl($name));

        return $this->redirect('/upstreams');
    }

    /**
     * @param array<string, mixed>|null $current
     * @param array<string, mixed> $values
     * @param array<string, string> $errors
     */
    private function renderForm(?array $current, array $values, array $errors): Response {
        $restConfig = $values['rest_config'] ?? '';
        if ($current !== null && $values === $current && is_string($restConfig) && $restConfig !== '') {
            $restConfig = json_encode(json_decode($restConfig, true), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        }

        return $this->render('upstreams/form.html.twig', [
            'current' => $current,
            'values' => ['rest_config' => $restConfig] + $values,
            'errors' => $errors,
            'chatgpt_url' => $current === null ? null : $this->upstreams->chatGptUrl($current['name']),
        ], new Response(status: $errors === [] ? 200 : 422));
    }
}
