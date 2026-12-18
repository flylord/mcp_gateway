<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218100000 extends AbstractMigration {
    public function getDescription(): string {
        return 'Every MCP server has an owner: upstreams.owner_id, no grants, no per user credentials';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $this->addSql('DROP TABLE IF EXISTS user_upstreams');
        $this->addSql('DROP TABLE IF EXISTS user_credentials');
        $this->addSql('ALTER TABLE upstreams ADD COLUMN owner_id int unsigned NULL AFTER name');
        $this->addSql('UPDATE upstreams SET owner_id = COALESCE((SELECT MIN(id) FROM users WHERE is_admin = 1), (SELECT MIN(id) FROM users))');
        $this->addSql('DELETE FROM upstreams WHERE owner_id IS NULL');
        $this->addSql('ALTER TABLE upstreams MODIFY owner_id int unsigned NOT NULL, ADD KEY upstreams_owner_idx (owner_id), ADD CONSTRAINT upstreams_owner_fk FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE upstreams DROP COLUMN auth_mode');
    }

    public function down(Schema $schema): void {
        $this->addSql("ALTER TABLE upstreams ADD COLUMN auth_mode enum('shared', 'per_user') NOT NULL DEFAULT 'shared' AFTER auth_header");
        $this->addSql('ALTER TABLE upstreams DROP FOREIGN KEY upstreams_owner_fk, DROP KEY upstreams_owner_idx');
        $this->addSql('CREATE TABLE user_upstreams (
            user_id int unsigned NOT NULL,
            upstream_name varchar(64) NOT NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            PRIMARY KEY (user_id, upstream_name),
            CONSTRAINT user_upstreams_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            CONSTRAINT user_upstreams_upstream_fk FOREIGN KEY (upstream_name) REFERENCES upstreams (name) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
        $this->addSql('INSERT INTO user_upstreams (user_id, upstream_name) SELECT owner_id, name FROM upstreams');
        $this->addSql('CREATE TABLE user_credentials (
            user_id int unsigned NOT NULL,
            upstream_name varchar(64) NOT NULL,
            credential varbinary(4096) NOT NULL,
            key_version smallint unsigned NOT NULL,
            updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
            PRIMARY KEY (user_id, upstream_name),
            CONSTRAINT user_credentials_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            CONSTRAINT user_credentials_upstream_fk FOREIGN KEY (upstream_name) REFERENCES upstreams (name) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
        $this->addSql('ALTER TABLE upstreams DROP COLUMN owner_id');
    }
}
