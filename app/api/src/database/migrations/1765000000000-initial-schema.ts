import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

export class InitialSchema1765000000000 implements MigrationInterface {
  name = 'InitialSchema1765000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id int unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username varchar(64) NOT NULL,
        password_hash varchar(255) NOT NULL,
        totp_secret varbinary(255) NULL,
        failed_logins smallint unsigned NOT NULL DEFAULT 0,
        locked_until datetime(3) NULL,
        disabled tinyint(1) NOT NULL DEFAULT 0,
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        UNIQUE KEY users_username_uq (username)
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query(`
      CREATE TABLE user_upstreams (
        user_id int unsigned NOT NULL,
        upstream_name varchar(64) NOT NULL,
        created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, upstream_name),
        CONSTRAINT user_upstreams_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query(`
      CREATE TABLE user_credentials (
        user_id int unsigned NOT NULL,
        upstream_name varchar(64) NOT NULL,
        credential varbinary(4096) NOT NULL,
        key_version smallint unsigned NOT NULL,
        updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (user_id, upstream_name),
        CONSTRAINT user_credentials_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query(`
      CREATE TABLE auth_codes (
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
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query(`
      CREATE TABLE refresh_tokens (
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
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query(`
      CREATE TABLE audit_log (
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
      ) ${TABLE_OPTIONS}
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['audit_log', 'refresh_tokens', 'auth_codes', 'user_credentials', 'user_upstreams', 'users']) {
      await queryRunner.query(`DROP TABLE ${table}`);
    }
  }
}
