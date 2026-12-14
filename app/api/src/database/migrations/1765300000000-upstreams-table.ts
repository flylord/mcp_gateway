import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

export class UpstreamsTable1765300000000 implements MigrationInterface {
  name = 'UpstreamsTable1765300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM user_upstreams');
    await queryRunner.query('DELETE FROM user_credentials');
    await queryRunner.query(`
      CREATE TABLE upstreams (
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
      ) ${TABLE_OPTIONS}
    `);
    await queryRunner.query('ALTER TABLE users ADD COLUMN is_admin tinyint(1) NOT NULL DEFAULT 0 AFTER disabled');
    await queryRunner.query(
      'ALTER TABLE user_upstreams ADD CONSTRAINT user_upstreams_upstream_fk FOREIGN KEY (upstream_name) REFERENCES upstreams (name) ON DELETE CASCADE',
    );
    await queryRunner.query(
      'ALTER TABLE user_credentials ADD CONSTRAINT user_credentials_upstream_fk FOREIGN KEY (upstream_name) REFERENCES upstreams (name) ON DELETE CASCADE',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE user_credentials DROP FOREIGN KEY user_credentials_upstream_fk');
    await queryRunner.query('ALTER TABLE user_upstreams DROP FOREIGN KEY user_upstreams_upstream_fk');
    await queryRunner.query('ALTER TABLE users DROP COLUMN is_admin');
    await queryRunner.query('DROP TABLE upstreams');
  }
}
