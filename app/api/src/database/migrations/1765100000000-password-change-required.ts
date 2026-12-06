import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PasswordChangeRequired1765100000000 implements MigrationInterface {
  name = 'PasswordChangeRequired1765100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN must_change_password tinyint(1) NOT NULL DEFAULT 1 AFTER password_hash');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users DROP COLUMN must_change_password');
  }
}
