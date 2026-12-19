<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class ConnectionLogRepository {
    public function __construct(private Connection $db) {
    }

    public function deleteOlderThan(int $days): int {
        return (int) $this->db->executeStatement('DELETE FROM connection_log WHERE created_at < UTC_TIMESTAMP(3) - INTERVAL ? DAY', [$days]);
    }

    public function deleteFor(string $upstream): void {
        $this->db->delete('connection_log', ['upstream' => $upstream]);
    }

    /** @return list<array<string, mixed>> */
    public function newest(string $upstream, bool $problemsOnly, int $limit, int $offset): array {
        $problems = $problemsOnly ? ' AND (l.result IS NOT NULL OR l.http_status IS NULL OR l.http_status >= 400 OR l.interrupted = 1)' : '';

        return $this->db->fetchAllAssociative(
            'SELECT l.created_at, l.method, l.rpc, l.tool, l.http_status, l.interrupted, l.result, l.error, l.protocol, l.ip, l.request_headers, l.request_body, l.duration_ms, u.username
             FROM connection_log l LEFT JOIN users u ON u.id = l.user_id
             WHERE l.upstream = ?'.$problems.' ORDER BY l.created_at DESC, l.id DESC LIMIT '.$limit.' OFFSET '.$offset,
            [$upstream],
        );
    }
}
