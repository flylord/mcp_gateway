<?php

declare(strict_types=1);

namespace App\Repository;

use Doctrine\DBAL\Connection;

final readonly class AccessRepository {
    public function __construct(private Connection $db) {
    }

    /** @return list<string> */
    public function grants(int $userId): array {
        return $this->db->fetchFirstColumn('SELECT upstream_name FROM user_upstreams WHERE user_id = ? ORDER BY upstream_name', [$userId]);
    }

    /**
     * @param list<string> $add
     * @param list<string> $remove
     */
    public function change(int $userId, array $add, array $remove): void {
        $this->db->transactional(static function (Connection $db) use ($userId, $add, $remove): void {
            foreach ($add as $name) {
                $db->insert('user_upstreams', ['user_id' => $userId, 'upstream_name' => $name]);
            }
            foreach ($remove as $name) {
                $db->delete('user_upstreams', ['user_id' => $userId, 'upstream_name' => $name]);
                $db->delete('user_credentials', ['user_id' => $userId, 'upstream_name' => $name]);
            }
        });
    }
}
