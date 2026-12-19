<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219200000 extends AbstractMigration {
    public function getDescription(): string {
        return 'connection_log.tool: tool name of a tools/call request';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $this->addSql('ALTER TABLE connection_log ADD tool varchar(128) NULL AFTER rpc');
    }

    public function down(Schema $schema): void {
        $this->addSql('ALTER TABLE connection_log DROP COLUMN tool');
    }
}
