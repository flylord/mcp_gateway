<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219210000 extends AbstractMigration {
    public function getDescription(): string {
        return 'connection_log: request headers (credentials redacted) and request body';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $this->addSql('ALTER TABLE connection_log ADD request_headers longtext NULL AFTER ip, ADD request_body mediumtext NULL AFTER request_headers');
    }

    public function down(Schema $schema): void {
        $this->addSql('ALTER TABLE connection_log DROP COLUMN request_headers, DROP COLUMN request_body');
    }
}
