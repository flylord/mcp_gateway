import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TokenGeneration1765200000000 implements MigrationInterface {
  name = 'TokenGeneration1765200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN token_generation int unsigned NOT NULL DEFAULT 0 AFTER disabled');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users DROP COLUMN token_generation');
  }
}
