<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218000000 extends AbstractMigration {
    public function getDescription(): string {
        return 'Activation links: nullable password_hash and user_activations';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $this->addSql('ALTER TABLE users MODIFY password_hash varchar(255) NULL');
        $this->addSql('CREATE TABLE user_activations (
            user_id int unsigned NOT NULL PRIMARY KEY,
            token_hash char(64) NOT NULL,
            pending_totp varbinary(255) NULL,
            expires_at datetime(3) NOT NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            UNIQUE KEY user_activations_token_uq (token_hash),
            CONSTRAINT user_activations_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    }

    public function down(Schema $schema): void {
        $this->addSql('DROP TABLE IF EXISTS user_activations');
        $this->addSql("UPDATE users SET password_hash = '' WHERE password_hash IS NULL");
        $this->addSql('ALTER TABLE users MODIFY password_hash varchar(255) NOT NULL');
    }
}
