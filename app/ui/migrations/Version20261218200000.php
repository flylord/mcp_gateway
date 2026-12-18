<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218200000 extends AbstractMigration {
    public function getDescription(): string {
        return 'connection_log: one row per gateway request to an MCP server';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $this->addSql('CREATE TABLE connection_log (
            id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
            upstream varchar(64) NOT NULL,
            user_id int unsigned NULL,
            created_at datetime(3) NOT NULL,
            method varchar(8) NOT NULL,
            rpc varchar(32) NULL,
            http_status smallint unsigned NULL,
            interrupted tinyint(1) NOT NULL DEFAULT 0,
            result varchar(64) NULL,
            error varchar(255) NULL,
            protocol varchar(10) NULL,
            ip varchar(45) NOT NULL,
            duration_ms int unsigned NOT NULL,
            KEY connection_log_upstream_created_idx (upstream, created_at),
            KEY connection_log_created_idx (created_at),
            CONSTRAINT connection_log_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    }

    public function down(Schema $schema): void {
        $this->addSql('DROP TABLE IF EXISTS connection_log');
    }
}
