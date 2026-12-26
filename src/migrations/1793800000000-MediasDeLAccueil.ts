import { MigrationInterface, QueryRunner } from 'typeorm';

/** Le carrousel de photos et de vidéos de la page d'accueil. */
export class MediasDeLAccueil1793800000000 implements MigrationInterface {
  name = 'MediasDeLAccueil1793800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "medias_accueil_type_enum" AS ENUM('IMAGE', 'VIDEO')`,
    );
    await queryRunner.query(
      `CREATE TABLE "medias_accueil" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "type" "medias_accueil_type_enum" NOT NULL,
        "cle" character varying(300) NOT NULL,
        "legende" character varying(120),
        "ordre" integer NOT NULL DEFAULT 0,
        "visible" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_medias_accueil" PRIMARY KEY ("id")
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "medias_accueil"`);
    await queryRunner.query(`DROP TYPE "medias_accueil_type_enum"`);
  }
}
