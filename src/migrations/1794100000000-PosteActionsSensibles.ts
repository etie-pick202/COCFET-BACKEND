import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Réserve les suppressions, et la saisie d'événements passés, à certains postes.
 *
 * Tout administrateur pouvait supprimer. Le droit est ouvert d'office à la
 * présidence, au secrétariat, à la trésorerie et à leurs adjoints ; les
 * autres postes devront être cochés explicitement.
 */
export class PosteActionsSensibles1794100000000 implements MigrationInterface {
  name = 'PosteActionsSensibles1794100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "postes_bureau" ADD "actions_sensibles" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `UPDATE "postes_bureau" SET "actions_sensibles" = true WHERE "nom" ~* '^(vice[- ]*)?(pr.sident|secr.taire|tr.sori)'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "postes_bureau" DROP COLUMN "actions_sensibles"`,
    );
  }
}
