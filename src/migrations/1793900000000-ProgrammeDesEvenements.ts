import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * De quoi publier le programme de toute l'année à l'avance :
 *
 * - `billetterie_ouverte` : un événement s'annonce avant que l'on puisse s'y
 *   inscrire. Les événements existants restent ouverts, comme ils l'étaient ;
 * - statut `ANNULE` : un événement annulé reste affiché, avec son motif, au
 *   lieu de disparaître sans explication.
 */
export class ProgrammeDesEvenements1793900000000 implements MigrationInterface {
  name = 'ProgrammeDesEvenements1793900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "evenements" ADD "billetterie_ouverte" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" ADD "motif_annulation" character varying(300)`,
    );
    await this.changerLesStatuts(
      queryRunner,
      `'BROUILLON', 'PUBLIE', 'ANNULE', 'ARCHIVE'`,
    );
  }

  /** Un événement annulé devient archivé : le seul autre état « fermé ». */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "evenements" SET "statut" = 'ARCHIVE' WHERE "statut" = 'ANNULE'`,
    );
    await this.changerLesStatuts(
      queryRunner,
      `'BROUILLON', 'PUBLIE', 'ARCHIVE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" DROP COLUMN "motif_annulation"`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" DROP COLUMN "billetterie_ouverte"`,
    );
  }

  private async changerLesStatuts(
    queryRunner: QueryRunner,
    valeurs: string,
  ): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."evenements_statut_enum" RENAME TO "evenements_statut_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."evenements_statut_enum" AS ENUM(${valeurs})`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" ALTER COLUMN "statut" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" ALTER COLUMN "statut" TYPE "public"."evenements_statut_enum" USING "statut"::"text"::"public"."evenements_statut_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "evenements" ALTER COLUMN "statut" SET DEFAULT 'BROUILLON'`,
    );
    await queryRunner.query(`DROP TYPE "public"."evenements_statut_enum_old"`);
  }
}
