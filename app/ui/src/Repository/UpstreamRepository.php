<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class UpstreamRepository {
    public function __construct(private Connection $db) {
    }

    /** @return list<array<string, mixed>> */
    public function ownedBy(int $ownerId): array {
        return $this->db->fetchAllAssociative('SELECT name, type, url, auth_type, secret IS NOT NULL AS has_secret, updated_at FROM upstreams WHERE owner_id = ? ORDER BY name', [$ownerId]);
    }

    public function exists(string $name): bool {
        return $this->db->fetchOne('SELECT 1 FROM upstreams WHERE name = ?', [$name]) !== false;
    }

    /** @return array<string, mixed>|null */
    public function findOwned(string $name, int $ownerId): ?array {
        $row = $this->db->fetchAssociative('SELECT * FROM upstreams WHERE name = ? AND owner_id = ?', [$name, $ownerId]);

        return $row ?: null;
    }

    /** @param array<string, string|null> $row */
    public function insert(array $row, int $ownerId, ?string $sealedSecret): void {
        $this->db->insert('upstreams', $row + ['owner_id' => $ownerId, 'secret' => $sealedSecret]);
    }

    /**
     * Saves the row; $sealedSecret null keeps the stored secret.
     *
     * @param array<string, string|null> $row
     */
    public function update(string $name, array $row, ?string $sealedSecret): void {
        unset($row['name']);
        $set = $row + ['updated_at' => (new \DateTimeImmutable())->format('Y-m-d H:i:s.v')];
        if ($sealedSecret !== null) {
            $set['secret'] = $sealedSecret;
        }
        $this->db->update('upstreams', $set, ['name' => $name]);
    }

    public function delete(string $name): void {
        $this->db->delete('upstreams', ['name' => $name]);
    }
}
