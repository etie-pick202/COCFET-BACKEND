import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { AppModule } from './../src/app.module';
import { Role } from './../src/common/enums/role.enum';
import { FiltreExceptionGlobal } from './../src/common/erreurs/filtre-exception-global';
import { Inscription } from './../src/modules/billetterie/entities/inscription.entity';
import {
  Evenement,
  StatutEvenement,
} from './../src/modules/evenement/entities/evenement.entity';
import { MailService } from './../src/modules/mail/mail.service';
import { Notification } from './../src/modules/notification/entities/notification.entity';
import {
  CompteDeTest,
  creerCompteAuthentifie,
  purgerUtilisateurs,
  habiliter,
} from './utils/authentification';

const EVENEMENTS = '/api/v1/evenements';

/** Publier l'année à l'avance, ouvrir plus tard, annuler si besoin. */
describe('Programme des événements (e2e)', () => {
  let app: INestApplication<App>;
  let evenements: Repository<Evenement>;
  let inscriptions: Repository<Inscription>;
  let notifications: Repository<Notification>;
  let admin: CompteDeTest;
  let alice: CompteDeTest;
  let bob: CompteDeTest;

  const dans = (jours: number) =>
    new Date(Date.now() + jours * 86_400_000).toISOString();
  const ligne = (surcharge: Record<string, unknown> = {}) => ({
    titre: 'Gala des finissants',
    description: 'Soirée de clôture du mandat.',
    dateDebut: dans(30),
    lieu: 'Campus UCAC-ICAM',
    ...surcharge,
  });
  const poster = (chemin: string, corps: object = {}, compte = admin) =>
    request(app.getHttpServer())
      .post(`${EVENEMENTS}${chemin}`)
      .set(compte.entetes)
      .send(corps);
  const publies = async (...lignes: object[]): Promise<Evenement[]> => {
    const r = await poster('/programme', {
      evenements: lignes,
      publier: true,
    }).expect(201);
    return r.body as Evenement[];
  };
  const message = (corps: unknown) => (corps as { message: string }).message;
  const notificationsDe = (compte: CompteDeTest) =>
    notifications.find({
      where: { user: { id: compte.user.id } },
      order: { createdAt: 'DESC' },
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        envoyerNotification: jest.fn().mockResolvedValue(undefined),
        envoyerBillet: jest.fn().mockResolvedValue(undefined),
      })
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
    inscriptions = app.get(getRepositoryToken(Inscription));
    notifications = app.get(getRepositoryToken(Notification));
  });

  const vider = async () => {
    await inscriptions.createQueryBuilder().delete().execute();
    await notifications.createQueryBuilder().delete().execute();
    await evenements.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
  };

  beforeEach(async () => {
    await vider();
    admin = await creerCompteAuthentifie(app, { role: Role.ADMIN });
    alice = await creerCompteAuthentifie(app, { prenom: 'Alice' });
    bob = await creerCompteAuthentifie(app, { prenom: 'Bob' });
  });

  afterAll(async () => {
    await vider();
    await app.close();
  });

  describe('date encore incomplète', () => {
    const jour = (surcharge: object = {}) =>
      ligne({ precisionDate: 'JOUR', ...surcharge });

    it('annonce un jour sans heure, billetterie fermée d’office', async () => {
      const [e] = await publies(jour({ dateDebut: '2090-02-20T07:00:00Z' }));

      expect(e.precisionDate).toBe('JOUR');
      expect(e.billetterieOuverte).toBe(false);
      expect(new Date(e.dateDebut).toISOString()).toBe(
        '2090-02-20T22:59:00.000Z',
      );
    });

    it('annonce un mois sans donner de jour', async () => {
      await publies(
        ligne({ precisionDate: 'MOIS', dateDebut: '2090-04-03T07:00:00Z' }),
      );

      const [recue] = await notificationsDe(alice);
      expect(recue.message).toContain('en avril 2090');
    });

    it('exige une heure avant d’ouvrir la billetterie', async () => {
      const r = await poster('', jour({ billetterieOuverte: true })).expect(
        400,
      );
      expect(message(r.body)).toContain('Fixez d’abord');

      const [e] = await publies(jour());
      await poster(`/${e.id}/billetterie/ouvrir`).expect(400);

      await request(app.getHttpServer())
        .patch(`${EVENEMENTS}/${e.id}`)
        .set(admin.entetes)
        .send({ precisionDate: 'HEURE', dateDebut: dans(30) })
        .expect(200);
      await poster(`/${e.id}/billetterie/ouvrir`).expect(201);
    });

    it('ne retire pas son heure à un événement ouvert ou déjà rempli', async () => {
      const [e] = await publies(ligne());
      const retirer = () =>
        request(app.getHttpServer())
          .patch(`${EVENEMENTS}/${e.id}`)
          .set(admin.entetes)
          .send({ precisionDate: 'JOUR' });

      expect(message((await retirer().expect(400)).body)).toContain('Fermez');
      await evenements.update(e.id, {
        billetterieOuverte: false,
        inscriptionsActuelles: 2,
      });
      expect(message((await retirer().expect(400)).body)).toContain('inscrits');
    });

    it('retire la date de fin quand on l’efface, la garde sinon', async () => {
      const [e] = await publies(
        ligne({ dateDebut: dans(30), dateFin: dans(33) }),
      );
      const modifier = async (corps: object) => {
        const r = await request(app.getHttpServer())
          .patch(`${EVENEMENTS}/${e.id}`)
          .set(admin.entetes)
          .send(corps)
          .expect(200);
        return (r.body as Evenement).dateFin;
      };

      await expect(modifier({ titre: 'Semaine du gala' })).resolves.toBe(
        new Date(e.dateFin!).toISOString(),
      );
      await expect(modifier({ dateFin: null })).resolves.toBeNull();
    });
  });

  describe('saisie groupée', () => {
    it('publie toute l’année avec une seule notification par personne', async () => {
      const crees = await publies(
        ...[10, 40, 80, 120, 200].map((j, i) =>
          ligne({ titre: `Activité ${i + 1}`, dateDebut: dans(j) }),
        ),
      );

      expect(crees).toHaveLength(5);
      expect(crees.every((e) => e.statut === StatutEvenement.PUBLIE)).toBe(
        true,
      );
      const recues = await notificationsDe(alice);
      expect(recues).toHaveLength(1);
      expect(recues[0].titre).toContain('5 événements');
      expect(recues[0].message).toContain('et 2 autres');
      expect(recues[0].lien).toBe('/evenements');
    });

    it('garde les brouillons cachés et silencieux', async () => {
      const r = await poster('/programme', {
        evenements: [ligne(), ligne()],
      }).expect(201);

      expect((r.body as Evenement[]).map((e) => e.statut)).toEqual([
        StatutEvenement.BROUILLON,
        StatutEvenement.BROUILLON,
      ]);
      await expect(notifications.count()).resolves.toBe(0);
    });

    it('n’enregistre rien si une seule ligne est refusée, et la désigne', async () => {
      const r = await poster('/programme', {
        evenements: [ligne(), ligne({ titre: 'Rentrée', dateFin: dans(-5) })],
        publier: true,
      }).expect(400);

      expect(message(r.body)).toContain('ligne 2 (« Rentrée »)');
      await expect(evenements.count()).resolves.toBe(0);
    });

    it('ajoute les oubliés du passé sans les annoncer', async () => {
      await habiliter(app, admin);
      await publies(
        ligne({ titre: 'Match Bleu', dateDebut: dans(-30) }),
        ligne({ titre: 'Noël', dateDebut: dans(-15) }),
      );
      await expect(notifications.count()).resolves.toBe(0);

      await publies(
        ligne({ titre: 'Rentrée', dateDebut: dans(-60) }),
        ligne({ titre: 'Gala' }),
      );
      const recues = await notificationsDe(alice);
      expect(recues).toHaveLength(1);
      expect(recues[0].titre).toContain('1 événement');
      expect(recues[0].message).toContain('Gala');
      expect(recues[0].message).not.toContain('Rentrée');

      const visibles = await request(app.getHttpServer())
        .get(EVENEMENTS)
        .expect(200);
      expect((visibles.body as { donnees: unknown[] }).donnees).toHaveLength(4);
    });

    it('montre au bureau la même chose qu’au public, sur demande', async () => {
      await poster('', ligne()).expect(201);
      const lire = async (query: object) => {
        const r = await request(app.getHttpServer())
          .get(EVENEMENTS)
          .query(query)
          .set(admin.entetes)
          .expect(200);
        return (r.body as { donnees: unknown[] }).donnees;
      };

      await expect(lire({})).resolves.toHaveLength(1);
      await expect(lire({ vuePublique: true })).resolves.toHaveLength(0);
    });

    it('refuse la saisie groupée à un étudiant', async () => {
      await poster('/programme', { evenements: [ligne()] }, alice).expect(403);
    });

    it('publie des brouillons ensemble, une seule notification', async () => {
      const r = await poster('/programme', {
        evenements: [ligne(), ligne()],
      }).expect(201);
      const ids = (r.body as Evenement[]).map((e) => e.id);

      await poster('/publier-lot', { ids }).expect(201);
      // Rejoué, il ne prévient plus personne.
      await poster('/publier-lot', { ids }).expect(201);

      await expect(
        evenements.countBy({ statut: StatutEvenement.PUBLIE }),
      ).resolves.toBe(2);
      await expect(notificationsDe(alice)).resolves.toHaveLength(1);
    });

    it('publie un lot d’un seul comme un événement ordinaire', async () => {
      const [evenement] = await publies(ligne());

      const [recue] = await notificationsDe(alice);
      expect(recue.lien).toBe(`/evenements/${evenement.id}`);
    });

    it('ne publie rien si l’un du lot est annulé, archivé ou inconnu', async () => {
      const [annule, archive] = await publies(
        ligne({ titre: 'Un annulé' }),
        ligne({ titre: 'Un archivé', dateDebut: dans(31) }),
      );
      await poster(`/${annule.id}/annuler`).expect(201);
      await poster(`/${archive.id}/archiver`).expect(201);

      await poster('/publier-lot', { ids: [annule.id] }).expect(400);
      await poster('/publier-lot', { ids: [archive.id] }).expect(400);
      await poster('/publier-lot', {
        ids: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
      }).expect(404);
    });
  });

  describe('billetterie', () => {
    it('annonce l’événement sans laisser personne s’inscrire', async () => {
      const [evenement] = await publies(ligne({ billetterieOuverte: false }));

      const liste = await request(app.getHttpServer())
        .get(EVENEMENTS)
        .expect(200);
      expect(liste.body).toMatchObject({
        donnees: [{ id: evenement.id, billetterieOuverte: false }],
      });
      expect((await notificationsDe(alice))[0].message).toContain(
        'ouvriront plus tard',
      );

      const seul = await poster(`/${evenement.id}/inscription`, {}, alice);
      expect(seul.status).toBe(400);
      expect(message(seul.body)).toContain('pas encore ouvertes');
      // L'inscription d'un proche passe par une autre porte : fermée aussi.
      await poster(
        `/${evenement.id}/inscription-groupe`,
        { participants: [{ userId: bob.user.id }] },
        alice,
      ).expect(400);
      await expect(
        evenements.findOneByOrFail({ id: evenement.id }),
      ).resolves.toMatchObject({ inscriptionsActuelles: 0 });
    });

    it('ouvre, prévient une fois, et laisse s’inscrire', async () => {
      const [evenement] = await publies(ligne({ billetterieOuverte: false }));
      await notifications.createQueryBuilder().delete().execute();

      await poster(`/${evenement.id}/billetterie/ouvrir`).expect(201);
      await poster(`/${evenement.id}/billetterie/ouvrir`).expect(201);

      const recues = await notificationsDe(alice);
      expect(recues).toHaveLength(1);
      expect(recues[0].titre).toContain('Inscriptions ouvertes');
      await poster(`/${evenement.id}/inscription`, {}, alice).expect(201);
    });

    it('ouvre sans bruit sur demande, ou tant que c’est un brouillon', async () => {
      const [evenement] = await publies(ligne({ billetterieOuverte: false }));
      const brouillon = await poster(
        '',
        ligne({ billetterieOuverte: false }),
      ).expect(201);
      await notifications.createQueryBuilder().delete().execute();

      await poster(`/${evenement.id}/billetterie/ouvrir`, {
        prevenir: false,
      }).expect(201);
      await poster(
        `/${(brouillon.body as Evenement).id}/billetterie/ouvrir`,
      ).expect(201);

      await expect(notifications.count()).resolves.toBe(0);
    });

    it('se referme en gardant les billets déjà pris', async () => {
      const [evenement] = await publies(ligne());
      await poster(`/${evenement.id}/inscription`, {}, alice).expect(201);

      await poster(`/${evenement.id}/billetterie/fermer`).expect(201);

      await poster(`/${evenement.id}/inscription`, {}, bob).expect(400);
      await expect(inscriptions.count()).resolves.toBe(1);
    });

    it('reste ouverte par défaut, comme avant', async () => {
      const [evenement] = await publies(ligne());
      expect(evenement.billetterieOuverte).toBe(true);
    });
  });

  describe('annulation', () => {
    it('reste affiché avec son motif, et ne prévient que les inscrits', async () => {
      const [evenement] = await publies(ligne());
      await poster(`/${evenement.id}/inscription`, {}, alice).expect(201);
      await notifications.createQueryBuilder().delete().execute();

      await poster(`/${evenement.id}/annuler`, {
        motif: 'Salle indisponible.',
      }).expect(201);
      await poster(`/${evenement.id}/annuler`).expect(201);

      const vu = await request(app.getHttpServer())
        .get(`${EVENEMENTS}/${evenement.id}`)
        .expect(200);
      expect(vu.body).toMatchObject({
        statut: StatutEvenement.ANNULE,
        motifAnnulation: 'Salle indisponible.',
      });
      const recues = await notificationsDe(alice);
      expect(recues).toHaveLength(1);
      expect(recues[0].message).toContain('Salle indisponible.');
      await expect(notificationsDe(bob)).resolves.toHaveLength(0);

      const refus = await poster(`/${evenement.id}/inscription`, {}, bob);
      expect(refus.status).toBe(400);
      expect(message(refus.body)).toContain('annulé');
    });

    it('laisse le public ne demander que ceux qui ont lieu', async () => {
      const [annule, maintenu] = await publies(
        ligne(),
        ligne({ dateDebut: dans(31) }),
      );
      await poster(`/${annule.id}/annuler`).expect(201);

      const tous = await request(app.getHttpServer()).get(EVENEMENTS);
      expect((tous.body as { donnees: unknown[] }).donnees).toHaveLength(2);
      const filtre = await request(app.getHttpServer())
        .get(EVENEMENTS)
        .query({ statut: StatutEvenement.PUBLIE });
      expect(filtre.body).toMatchObject({ donnees: [{ id: maintenu.id }] });
      expect((filtre.body as { donnees: unknown[] }).donnees).toHaveLength(1);
    });

    it('se rétablit, et le dit aux inscrits', async () => {
      const [evenement] = await publies(ligne());
      await poster(`/${evenement.id}/inscription`, {}, alice).expect(201);
      await poster(`/${evenement.id}/annuler`, { motif: 'Pluie.' });
      await notifications.createQueryBuilder().delete().execute();

      const r = await poster(`/${evenement.id}/retablir`).expect(201);

      expect(r.body).toMatchObject({
        statut: StatutEvenement.PUBLIE,
        motifAnnulation: null,
      });
      expect((await notificationsDe(alice))[0].titre).toContain('maintenu');
      await poster(`/${evenement.id}/retablir`).expect(400);
    });

    it('refuse d’annuler un brouillon ou un événement passé', async () => {
      const brouillon = await poster('', ligne()).expect(201);
      await poster(`/${(brouillon.body as Evenement).id}/annuler`).expect(400);

      const [passe] = await publies(ligne());
      await evenements.update(passe.id, { dateDebut: new Date(dans(-1)) });
      await poster(`/${passe.id}/annuler`).expect(400);
      await evenements.update(passe.id, { statut: StatutEvenement.ANNULE });
      await poster(`/${passe.id}/retablir`).expect(400);
    });
  });
});
