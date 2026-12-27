import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { AppModule } from './../src/app.module';
import { Role } from './../src/common/enums/role.enum';
import { FiltreExceptionGlobal } from './../src/common/erreurs/filtre-exception-global';
import { MembreBureau } from './../src/modules/bureau/entities/membre-bureau.entity';
import { PosteBureau } from './../src/modules/bureau/entities/poste-bureau.entity';
import { Evenement } from './../src/modules/evenement/entities/evenement.entity';
import { Generation } from './../src/modules/generation/entities/generation.entity';
import { MailService } from './../src/modules/mail/mail.service';
import {
  CompteDeTest,
  creerCompteAuthentifie,
  purgerUtilisateurs,
} from './utils/authentification';

const API = '/api/v1';
const EVENEMENTS = `${API}/evenements`;
const INCONNU = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

/** Supprimer, et écrire dans le passé : selon le poste, pas le seul rôle. */
describe('Actions sensibles (e2e)', () => {
  let app: INestApplication<App>;
  let evenements: Repository<Evenement>;
  let generations: Repository<Generation>;
  let postes: Repository<PosteBureau>;
  let membres: Repository<MembreBureau>;
  let secretaire: CompteDeTest;
  let communication: CompteDeTest;
  let exploitation: CompteDeTest;

  const dans = (jours: number) =>
    new Date(Date.now() + jours * 86_400_000).toISOString();
  const evenement = (jours: number) => ({
    titre: 'Match Bleu',
    description: 'Tournoi de football de Novembre Bleu.',
    dateDebut: dans(jours),
    lieu: 'Yansoki Stadium',
  });
  const poster = (compte: CompteDeTest, chemin: string, corps: object = {}) =>
    request(app.getHttpServer())
      .post(`${EVENEMENTS}${chemin}`)
      .set(compte.entetes)
      .send(corps);
  const modifier = (compte: CompteDeTest, id: string, corps: object) =>
    request(app.getHttpServer())
      .patch(`${EVENEMENTS}/${id}`)
      .set(compte.entetes)
      .send(corps);
  const supprimer = (compte: CompteDeTest, chemin: string) =>
    request(app.getHttpServer()).delete(`${API}${chemin}`).set(compte.entetes);
  const cree = async (compte: CompteDeTest, jours: number) =>
    (
      (await poster(compte, '', evenement(jours)).expect(201)).body as {
        id: string;
      }
    ).id;

  const vider = async () => {
    await evenements.createQueryBuilder().delete().execute();
    await membres.createQueryBuilder().delete().execute();
    await postes.createQueryBuilder().delete().execute();
    await generations.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ envoyerNotification: jest.fn().mockResolvedValue(undefined) })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new FiltreExceptionGlobal());
    await app.init();
    evenements = app.get(getRepositoryToken(Evenement));
    generations = app.get(getRepositoryToken(Generation));
    postes = app.get(getRepositoryToken(PosteBureau));
    membres = app.get(getRepositoryToken(MembreBureau));
  });

  beforeEach(async () => {
    await vider();
    const generation = await generations.save(
      generations.create({ annee: 2027, nom: 'ATLAS', isActive: true }),
    );
    const nommer = async (nom: string, actionsSensibles: boolean) => {
      const compte = await creerCompteAuthentifie(app, {
        role: Role.ADMIN,
        promotion: 2027,
      });
      const poste = await postes.save(postes.create({ nom, actionsSensibles }));
      await membres.save(
        membres.create({ generation, poste, user: compte.user }),
      );
      return compte;
    };
    secretaire = await nommer('Secrétaire', true);
    communication = await nommer('Responsable Communication', false);
    exploitation = await creerCompteAuthentifie(app, {
      role: Role.SUPER_ADMIN,
    });
  });

  afterAll(async () => {
    await vider();
    await app.close();
  });

  it('dit à chacun ce que son poste autorise', async () => {
    const droits = async (compte: CompteDeTest) =>
      (
        (
          await request(app.getHttpServer())
            .get(`${API}/bureau/mes-droits`)
            .set(compte.entetes)
            .expect(200)
        ).body as { actionsSensibles: boolean }
      ).actionsSensibles;

    await expect(droits(secretaire)).resolves.toBe(true);
    await expect(droits(exploitation)).resolves.toBe(true);
    await expect(droits(communication)).resolves.toBe(false);
    await request(app.getHttpServer())
      .get(`${API}/bureau/mes-droits`)
      .expect(401);
  });

  it.each([
    `/evenements/${INCONNU}`,
    `/sondages/${INCONNU}`,
    `/articles/${INCONNU}`,
    `/produits/${INCONNU}`,
    `/sponsors/${INCONNU}`,
    `/sponsors/paliers/${INCONNU}`,
    `/generations/${INCONNU}`,
    `/accueil/medias/${INCONNU}`,
  ])('réserve la suppression de %s aux postes habilités', async (chemin) => {
    await supprimer(communication, chemin).expect(403);
    await supprimer(secretaire, chemin).expect(404);
    await supprimer(exploitation, chemin).expect(404);
  });

  it('réserve aussi la suppression de fichiers et de logos', async () => {
    await supprimer(communication, '/fichiers?cle=articles/x.png').expect(403);
    await supprimer(
      communication,
      `/generations/${INCONNU}/logos?cle=x`,
    ).expect(403);
  });

  it('exige en plus la trésorerie pour supprimer une cotisation', async () => {
    await supprimer(secretaire, `/cotisations/${INCONNU}`).expect(403);
    await supprimer(exploitation, `/cotisations/${INCONNU}`).expect(404);
  });

  it('réserve la saisie d’un événement passé', async () => {
    await poster(communication, '', evenement(-10)).expect(403);
    const lot = { evenements: [evenement(5), evenement(-10)], publier: true };
    await poster(communication, '/programme', lot).expect(403);
    await expect(evenements.count()).resolves.toBe(0);

    await poster(secretaire, '/programme', lot).expect(201);
    await poster(exploitation, '', evenement(-10)).expect(201);
    // Ce qui vient reste ouvert à toute l'administration.
    const id = await cree(communication, 10);
    await poster(communication, `/${id}/publier`).expect(201);
  });

  it('ne laisse pas contourner par un brouillon ou une modification', async () => {
    const passe = await cree(secretaire, -10);
    await poster(communication, `/${passe}/publier`).expect(403);
    await poster(communication, '/publier-lot', { ids: [passe] }).expect(403);
    // Corriger le texte sans toucher à la date reste permis.
    await modifier(communication, passe, { lieu: 'Campus' }).expect(200);

    const aVenir = await cree(communication, 10);
    await modifier(communication, aVenir, { dateDebut: dans(-3) }).expect(403);
    await modifier(secretaire, aVenir, { dateDebut: dans(-3) }).expect(200);
  });
});
