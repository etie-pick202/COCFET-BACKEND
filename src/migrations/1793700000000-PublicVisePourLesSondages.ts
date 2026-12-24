import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * À qui s'adresse un sondage : tous, le campus, les finissants, des
 * promotions précises, les alumni, les externes — cumulables.
 *
 * Remplace `campus_uniquement`, qui ne savait dire que « campus » ou « tous ».
 * Rien ne se perd : `vrai` devient « campus », `faux` devient « tous », ce que
 * ces deux valeurs voulaient déjà dire.
 */
export class PublicVisePourLesSondages1793700000000 implements MigrationInterface {
  name = 'PublicVisePourLesSondages1793700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sondages" ADD "cibles" jsonb NOT NULL DEFAULT '["CAMPUS"]'`,
    );
    await queryRunner.query(
      `ALTER TABLE "sondages" ADD "promotions" jsonb NOT NULL DEFAULT '[]'`,
    );
    await queryRunner.query(
      `UPDATE "sondages" SET "cibles" = '["TOUS"]' WHERE "campus_uniquement" = false`,
    );
    await queryRunner.query(
      `ALTER TABLE "sondages" DROP COLUMN "campus_uniquement"`,
    );
  }

  /**
   * Retour au booléen : seul « tous » rouvre le sondage aux externes. Les
   * audiences plus fines (finissants, promotions…) n'ont pas d'équivalent et
   * redeviennent « campus », le plus proche.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sondages" ADD "campus_uniquement" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `UPDATE "sondages" SET "campus_uniquement" = false WHERE "cibles" ? 'TOUS' OR "cibles" ? 'EXTERNE'`,
    );
    await queryRunner.query(`ALTER TABLE "sondages" DROP COLUMN "promotions"`);
    await queryRunner.query(`ALTER TABLE "sondages" DROP COLUMN "cibles"`);
  }
}
