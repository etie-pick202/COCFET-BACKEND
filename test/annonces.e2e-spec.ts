import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { AppModule } from './../src/app.module';
import { Role } from './../src/common/enums/role.enum';
import { FiltreExceptionGlobal } from './../src/common/erreurs/filtre-exception-global';
import { MailService } from './../src/modules/mail/mail.service';
import { AnnonceService } from './../src/modules/notification/annonce.service';
import { AnnonceExposee } from './../src/modules/notification/dto/annonce.dto';
import { AnnonceProgrammee } from './../src/modules/notification/entities/annonce-programmee.entity';
import { Notification } from './../src/modules/notification/entities/notification.entity';
import { NotificationService } from './../src/modules/notification/notification.service';
import {
  CompteDeTest,
  creerCompteAuthentifie,
  habiliter,
  purgerUtilisateurs,
} from './utils/authentification';

const ANNONCES = '/api/v1/annonces';
const HEURE = 3_600_000;
const INCONNU = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('Annonces programmées (e2e)', () => {
  let app: INestApplication<App>;
  let service: AnnonceService;
  let annonces: Repository<AnnonceProgrammee>;
  let notifications: Repository<Notification>;
  let auteur: CompteDeTest;
  let collegue: CompteDeTest;
  let etudiant: CompteDeTest;

  const dans = (heures: number) => new Date(Date.now() + heures * HEURE);
  const annonce = (surcharge: object = {}) => ({
    type: 'SYSTEME',
    titre: 'Vœux du bureau',
    message: 'Bonne année à tous.',
    programmeeLe: dans(1).toISOString(),
    ...surcharge,
  });
  const appeler = (
    methode: 'get' | 'post' | 'put' | 'delete',
    compte: CompteDeTest,
    chemin = '',
    corps?: object,
  ) =>
    request(app.getHttpServer())
      [methode](`${ANNONCES}${chemin}`)
      .set(compte.entetes)
      .send(corps);
  const programmer = async (surcharge: object = {}) =>
    (await appeler('post', auteur, '', annonce(surcharge)).expect(201))
      .body as AnnonceExposee;
  const lister = async (compte: CompteDeTest) =>
    (await appeler('get', compte).expect(200)).body as AnnonceExposee[];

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
    service = app.get(AnnonceService);
    annonces = app.get(getRepositoryToken(AnnonceProgrammee));
    notifications = app.get(getRepositoryToken(Notification));
  });

  beforeEach(async () => {
    await annonces.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
    auteur = await creerCompteAuthentifie(app, { role: Role.ADMIN });
    collegue = await creerCompteAuthentifie(app, { role: Role.ADMIN });
    etudiant = await creerCompteAuthentifie(app);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await annonces.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
    await app.close();
  });

  it('attend l’heure dite, puis n’envoie qu’une fois', async () => {
    await programmer({ roles: ['STUDENT'], lien: '/evenements' });

    await expect(service.envoyerLesAnnoncesDues()).resolves.toBe(0);
    await expect(notifications.count()).resolves.toBe(0);

    // Deux instances qui se réveillent à la même minute.
    const passages = await Promise.all([
      service.envoyerLesAnnoncesDues(dans(2)),
      service.envoyerLesAnnoncesDues(dans(2)),
    ]);
    expect(passages[0] + passages[1]).toBe(1);

    const recues = await notifications.find({ relations: { user: true } });
    expect(recues).toHaveLength(1);
    expect(recues[0]).toMatchObject({
      titre: 'Vœux du bureau',
      lien: '/evenements',
      user: { id: etudiant.user.id },
    });

    const [partie] = await lister(auteur);
    expect(partie).toMatchObject({ destinataires: 1, modifiable: false });
    expect(partie.envoyeeLe).not.toBeNull();
  });

  it('cible les comptes présents à l’heure de l’envoi', async () => {
    await programmer({ roles: ['STUDENT'], promotion: 2027 });
    await creerCompteAuthentifie(app, { promotion: 2027 });
    await creerCompteAuthentifie(app, { promotion: 2028 });

    await service.envoyerLesAnnoncesDues(dans(2));

    await expect(notifications.count()).resolves.toBe(2);
  });

  it('signale un envoi en échec sans bloquer les autres ni recommencer', async () => {
    await programmer({ titre: 'Première' });
    await programmer({ titre: 'Seconde', programmeeLe: dans(1.5) });
    jest
      .spyOn(app.get(NotificationService), 'diffuser')
      .mockRejectedValueOnce(new Error('base indisponible'));

    await expect(service.envoyerLesAnnoncesDues(dans(2))).resolves.toBe(1);
    await expect(service.envoyerLesAnnoncesDues(dans(2))).resolves.toBe(0);

    const parTitre = new Map((await lister(auteur)).map((a) => [a.titre, a]));
    expect(parTitre.get('Première')?.destinataires).toBeNull();
    expect(parTitre.get('Seconde')?.destinataires).toBe(3);
  });

  it('refuse une heure passée ou absente, et tout autre que le bureau', async () => {
    const poster = (compte: CompteDeTest, corps: object) =>
      appeler('post', compte, '', corps);
    await poster(auteur, annonce({ programmeeLe: dans(-1) })).expect(400);
    await poster(auteur, annonce({ programmeeLe: undefined })).expect(400);
    await poster(etudiant, annonce()).expect(403);
    await appeler('get', etudiant).expect(403);
  });

  it('laisse l’auteur corriger puis annuler', async () => {
    const { id } = await programmer({ roles: ['STUDENT'], promotion: 2027 });

    const corrigee = (
      await appeler(
        'put',
        auteur,
        `/${id}`,
        annonce({ titre: 'Corrigé' }),
      ).expect(200)
    ).body as AnnonceExposee;
    // Un critère retiré du formulaire l'est aussi en base.
    expect(corrigee).toMatchObject({
      titre: 'Corrigé',
      roles: [],
      promotion: null,
      modifiable: true,
    });

    await appeler('delete', auteur, `/${id}`).expect(204);
    await appeler('delete', auteur, `/${id}`).expect(404);
    await expect(service.envoyerLesAnnoncesDues(dans(2))).resolves.toBe(0);
  });

  it('protège l’annonce d’un collègue, sauf des postes habilités', async () => {
    const { id } = await programmer();

    expect((await lister(collegue))[0].modifiable).toBe(false);
    await appeler('put', collegue, `/${id}`, annonce()).expect(403);
    await appeler('delete', collegue, `/${id}`).expect(403);

    await habiliter(app, collegue);
    expect((await lister(collegue))[0].modifiable).toBe(true);
    await appeler('delete', collegue, `/${id}`).expect(204);
  });

  it('ne touche plus à une annonce partie', async () => {
    const { id } = await programmer();
    await service.envoyerLesAnnoncesDues(dans(2));

    await appeler('put', auteur, `/${id}`, annonce()).expect(400);
    await appeler('delete', auteur, `/${id}`).expect(400);
    await appeler('delete', auteur, `/${INCONNU}`).expect(404);
  });
});
