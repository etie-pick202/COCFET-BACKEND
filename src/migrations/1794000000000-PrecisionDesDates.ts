import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Une activité s'annonce avant que son heure, voire son jour, soit fixé.
 * Les événements existants ont tous une heure : ils la gardent.
 */
export class PrecisionDesDates1794000000000 implements MigrationInterface {
  name = 'PrecisionDesDates1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."evenements_precision_date_enum" AS ENUM('HEURE', 'JOUR', 'MOIS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" ADD "precision_date" "public"."evenements_precision_date_enum" NOT NULL DEFAULT 'HEURE'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evenements" DROP COLUMN "precision_date"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."evenements_precision_date_enum"`,
    );
  }
}
