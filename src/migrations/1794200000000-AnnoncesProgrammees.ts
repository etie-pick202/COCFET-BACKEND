import { MigrationInterface, QueryRunner } from 'typeorm';

/** Garde les annonces dont l'envoi est fixé à une heure à venir. */
export class AnnoncesProgrammees1794200000000 implements MigrationInterface {
  name = 'AnnoncesProgrammees1794200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "annonces_programmees" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "type" character varying NOT NULL,
        "titre" character varying(150) NOT NULL,
        "message" text NOT NULL,
        "lien" character varying(255),
        "roles" text,
        "promotion" integer,
        "finissants_seulement" boolean NOT NULL DEFAULT false,
        "programmee_le" TIMESTAMP WITH TIME ZONE NOT NULL,
        "envoyee_le" TIMESTAMP WITH TIME ZONE,
        "destinataires" integer,
        "auteur_id" uuid,
        CONSTRAINT "PK_annonces_programmees" PRIMARY KEY ("id"),
        CONSTRAINT "FK_annonces_programmees_auteur" FOREIGN KEY ("auteur_id")
          REFERENCES "users"("id") ON DELETE SET NULL
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_annonces_programmees_dues" ON "annonces_programmees" ("programmee_le") WHERE "envoyee_le" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "annonces_programmees"`);
  }
}
