<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/** Baseline: the full schema, adopting a database the old TypeORM migrations already built. */
final class Version20261217000000 extends AbstractMigration {
    private const string TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

    public function getDescription(): string {
        return 'Gateway schema: users, upstreams, grants, credentials, OAuth state, audit log';
    }

    public function isTransactional(): bool {
        return false;
    }

    public function up(Schema $schema): void {
        $hadUpstreams = $this->tableExists('upstreams');
        $this->run('CREATE TABLE IF NOT EXISTS users (
            id int unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
            username varchar(64) NOT NULL,
            password_hash varchar(255) NOT NULL,
            must_change_password tinyint(1) NOT NULL DEFAULT 1,
            totp_secret varbinary(255) NULL,
            failed_logins smallint unsigned NOT NULL DEFAULT 0,
            locked_until datetime(3) NULL,
            disabled tinyint(1) NOT NULL DEFAULT 0,
            is_admin tinyint(1) NOT NULL DEFAULT 0,
            token_generation int unsigned NOT NULL DEFAULT 0,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            UNIQUE KEY users_username_uq (username)
        ) '.self::TABLE_OPTIONS);
        $this->run('ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password tinyint(1) NOT NULL DEFAULT 1 AFTER password_hash');
        $this->run('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin tinyint(1) NOT NULL DEFAULT 0 AFTER disabled');
        $this->run('ALTER TABLE users ADD COLUMN IF NOT EXISTS token_generation int unsigned NOT NULL DEFAULT 0 AFTER is_admin');
        $this->run("CREATE TABLE IF NOT EXISTS upstreams (
            name varchar(64) NOT NULL PRIMARY KEY,
            type enum('mcp', 'rest') NOT NULL DEFAULT 'mcp',
            url varchar(2048) NOT NULL,
            auth_type enum('bearer', 'basic', 'api_key') NOT NULL,
            auth_header varchar(128) NULL,
            auth_mode enum('shared', 'per_user') NOT NULL,
            secret varbinary(4096) NULL,
            rest_config json NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
        ) ".self::TABLE_OPTIONS);
        $this->run('CREATE TABLE IF NOT EXISTS user_upstreams (
            user_id int unsigned NOT NULL,
            upstream_name varchar(64) NOT NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            PRIMARY KEY (user_id, upstream_name),
            CONSTRAINT user_upstreams_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) '.self::TABLE_OPTIONS);
        $this->run('CREATE TABLE IF NOT EXISTS user_credentials (
            user_id int unsigned NOT NULL,
            upstream_name varchar(64) NOT NULL,
            credential varbinary(4096) NOT NULL,
            key_version smallint unsigned NOT NULL,
            updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
            PRIMARY KEY (user_id, upstream_name),
            CONSTRAINT user_credentials_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) '.self::TABLE_OPTIONS);
        if (!$hadUpstreams) {
            $this->run('DELETE FROM user_upstreams');
            $this->run('DELETE FROM user_credentials');
        }
        $this->addForeignKey('user_upstreams', 'user_upstreams_upstream_fk');
        $this->addForeignKey('user_credentials', 'user_credentials_upstream_fk');
        $this->run('CREATE TABLE IF NOT EXISTS auth_codes (
            code_hash char(64) NOT NULL PRIMARY KEY,
            user_id int unsigned NOT NULL,
            client_id varchar(512) NOT NULL,
            redirect_uri varchar(2048) NOT NULL,
            code_challenge varchar(128) NOT NULL,
            resource varchar(2048) NOT NULL,
            scope varchar(1024) NULL,
            expires_at datetime(3) NOT NULL,
            used_at datetime(3) NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            KEY auth_codes_expires_idx (expires_at),
            CONSTRAINT auth_codes_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) '.self::TABLE_OPTIONS);
        $this->run('CREATE TABLE IF NOT EXISTS refresh_tokens (
            token_hash char(64) NOT NULL PRIMARY KEY,
            family_id char(36) NOT NULL,
            user_id int unsigned NOT NULL,
            client_id varchar(512) NOT NULL,
            resource varchar(2048) NOT NULL,
            scope varchar(1024) NULL,
            expires_at datetime(3) NOT NULL,
            rotated_at datetime(3) NULL,
            revoked_at datetime(3) NULL,
            created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            KEY refresh_tokens_family_idx (family_id),
            KEY refresh_tokens_user_idx (user_id),
            KEY refresh_tokens_expires_idx (expires_at),
            CONSTRAINT refresh_tokens_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) '.self::TABLE_OPTIONS);
        $this->run('CREATE TABLE IF NOT EXISTS audit_log (
            id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
            user_id int unsigned NULL,
            upstream varchar(64) NOT NULL,
            tool varchar(255) NULL,
            started_at datetime(3) NOT NULL,
            duration_ms int unsigned NOT NULL,
            status varchar(32) NOT NULL,
            KEY audit_log_started_idx (started_at),
            KEY audit_log_user_started_idx (user_id, started_at),
            CONSTRAINT audit_log_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        ) '.self::TABLE_OPTIONS);
        $this->run('DROP TABLE IF EXISTS migrations');
    }

    public function down(Schema $schema): void {
        foreach (['audit_log', 'refresh_tokens', 'auth_codes', 'user_credentials', 'user_upstreams', 'upstreams', 'users'] as $table) {
            $this->run('DROP TABLE IF EXISTS '.$table);
        }
    }

    private function run(string $sql): void {
        $this->connection->executeStatement($sql);
    }

    private function tableExists(string $table): bool {
        return $this->connection->createSchemaManager()->tablesExist([$table]);
    }

    private function addForeignKey(string $table, string $name): void {
        $exists = (int) $this->connection->fetchOne(
            "SELECT COUNT(*) FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = ? AND constraint_type = 'FOREIGN KEY'",
            [$table, $name],
        );
        if ($exists === 0) {
            $this->run("ALTER TABLE {$table} ADD CONSTRAINT {$name} FOREIGN KEY (upstream_name) REFERENCES upstreams (name) ON DELETE CASCADE");
        }
    }
}
