<?php

declare(strict_types=1);

namespace App\Service;

use App\Repository\ConnectionLogRepository;

final readonly class ConnectionLogService {
    public const int PAGE_SIZE = 50;

    public const int MAX_PAGE = 10000;

    public const int KEEP_DAYS = 30;

    public function __construct(private ConnectionLogRepository $logs) {
    }

    /** @return array{rows: list<array<string, mixed>>, has_more: bool} */
    public function page(string $upstream, int $page, bool $problemsOnly): array {
        $page = min(max(1, $page), self::MAX_PAGE);
        $rows = $this->logs->newest($upstream, $problemsOnly, self::PAGE_SIZE + 1, ($page - 1) * self::PAGE_SIZE);

        return ['rows' => array_map(self::details(...), array_slice($rows, 0, self::PAGE_SIZE)), 'has_more' => count($rows) > self::PAGE_SIZE];
    }

    /**
     * @param array<string, mixed> $row
     *
     * @return array<string, mixed>
     */
    private static function details(array $row): array {
        $headers = is_string($row['request_headers'] ?? null) ? json_decode($row['request_headers'], true) : null;
        $row['headers'] = is_array($headers) ? $headers : [];
        $body = $row['request_body'] ?? null;
        if (is_string($body)) {
            $decoded = json_decode($body);
            $body = json_last_error() === JSON_ERROR_NONE ? json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) : $body;
        }
        $row['body'] = is_string($body) ? $body : null;

        return $row;
    }

    public function prune(): int {
        return $this->logs->deleteOlderThan(self::KEEP_DAYS);
    }
}
