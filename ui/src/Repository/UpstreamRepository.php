<?php

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class UpstreamRepository {
    public function __construct(private Connection $db) {
    }

    /** @return list<array<string, mixed>> */
    public function all(): array {
        return $this->db->fetchAllAssociative('SELECT name, type, url, auth_type, auth_mode, updated_at FROM upstreams ORDER BY name');
    }

    /** @return list<string> */
    public function names(): array {
        return $this->db->fetchFirstColumn('SELECT name FROM upstreams ORDER BY name');
    }

    /** @return array<string, mixed>|null */
    public function find(string $name): ?array {
        $row = $this->db->fetchAssociative('SELECT * FROM upstreams WHERE name = ?', [$name]);

        return $row ?: null;
    }

    /** @param array<string, string|null> $row */
    public function insert(array $row, ?string $sealedSecret): void {
        $this->db->insert('upstreams', $row + ['secret' => $sealedSecret]);
    }

    /**
     * Saves the row; $sealedSecret null keeps the stored secret unless $dropSecret.
     *
     * @param array<string, string|null> $row
     */
    public function update(string $name, array $row, ?string $sealedSecret, bool $dropSecret, bool $dropCredentials): void {
        unset($row['name']);
        $this->db->transactional(function (Connection $db) use ($name, $row, $sealedSecret, $dropSecret, $dropCredentials): void {
            $set = $row + ['updated_at' => (new \DateTimeImmutable())->format('Y-m-d H:i:s.v')];
            if ($dropSecret) {
                $set['secret'] = null;
            } elseif ($sealedSecret !== null) {
                $set['secret'] = $sealedSecret;
            }
            $db->update('upstreams', $set, ['name' => $name]);
            if ($dropCredentials) {
                $db->executeStatement('DELETE FROM user_credentials WHERE upstream_name = ?', [$name]);
            }
        });
    }

    /** @return list<int> */
    public function userIdsWithAccess(string $name): array {
        return array_map(intval(...), $this->db->fetchFirstColumn('SELECT user_id FROM user_upstreams WHERE upstream_name = ?', [$name]));
    }

    public function delete(string $name): void {
        $this->db->delete('upstreams', ['name' => $name]);
    }

    public function transactional(callable $work): void {
        $this->db->transactional(static function () use ($work): void {
            $work();
        });
    }
}
