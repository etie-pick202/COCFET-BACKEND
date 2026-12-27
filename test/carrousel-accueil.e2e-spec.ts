import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { AppModule } from './../src/app.module';
import { FiltreExceptionGlobal } from './../src/common/erreurs/filtre-exception-global';
import { Role } from './../src/common/enums/role.enum';
import { MediaAccueil } from './../src/modules/accueil/entities/media-accueil.entity';
import {
  CompteDeTest,
  creerCompteAuthentifie,
  purgerUtilisateurs,
  habiliter,
} from './utils/authentification';

const MEDIAS = '/api/v1/accueil/medias';
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);

describe('Carrousel de l’accueil (e2e)', () => {
  let app: INestApplication<App>;
  let medias: Repository<MediaAccueil>;
  let admin: CompteDeTest;
  let etudiant: CompteDeTest;

  const ajouter = async (legende: string): Promise<MediaAccueil> => {
    const envoi = await request(app.getHttpServer())
      .post('/api/v1/fichiers')
      .set(admin.entetes)
      .field('usage', 'accueil')
      .attach('fichier', PNG, 'photo.png')
      .expect(201);
    const reponse = await request(app.getHttpServer())
      .post(MEDIAS)
      .set(admin.entetes)
      .send({
        type: 'IMAGE',
        cle: (envoi.body as { cle: string }).cle,
        legende,
      })
      .expect(201);
    return reponse.body as MediaAccueil;
  };

  const publics = async (): Promise<MediaAccueil[]> =>
    (await request(app.getHttpServer()).get(MEDIAS).expect(200))
      .body as MediaAccueil[];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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
    medias = app.get(getRepositoryToken(MediaAccueil));
  });

  beforeEach(async () => {
    await medias.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
    admin = await creerCompteAuthentifie(app, {
      role: Role.ADMIN,
      promotion: null,
    });
    etudiant = await creerCompteAuthentifie(app);
  });

  afterAll(async () => {
    await medias.createQueryBuilder().delete().execute();
    await purgerUtilisateurs(app);
    await app.close();
  });

  it('se lit sans compte, fichiers compris', async () => {
    await expect(publics()).resolves.toEqual([]);
    const { cle } = await ajouter('Gala');

    await expect(publics()).resolves.toMatchObject([{ cle, legende: 'Gala' }]);
    await request(app.getHttpServer())
      .get('/api/v1/fichiers/url-signee')
      .query({ cle })
      .expect(200);
  });

  it('suit l’ordre choisi et tait les médias masqués', async () => {
    const a = await ajouter('A');
    const b = await ajouter('B');
    await request(app.getHttpServer())
      .put(`${MEDIAS}/ordre`)
      .set(admin.entetes)
      .send({ ids: [b.id, a.id] })
      .expect(200);
    expect((await publics()).map((m) => m.legende)).toEqual(['B', 'A']);

    await request(app.getHttpServer())
      .patch(`${MEDIAS}/${b.id}`)
      .set(admin.entetes)
      .send({ visible: false })
      .expect(200);
    expect((await publics()).map((m) => m.legende)).toEqual(['A']);

    const tous = await request(app.getHttpServer())
      .get(`${MEDIAS}/tous`)
      .set(admin.entetes)
      .expect(200);
    expect(tous.body).toHaveLength(2);
  });

  it('retire un média', async () => {
    await habiliter(app, admin);
    const { id } = await ajouter('A');
    await request(app.getHttpServer())
      .delete(`${MEDIAS}/${id}`)
      .set(admin.entetes)
      .expect(204);
    await expect(publics()).resolves.toEqual([]);
  });

  it('réserve la gestion au bureau', async () => {
    const corps = { type: 'IMAGE', cle: 'accueil/a.png' };
    await request(app.getHttpServer()).post(MEDIAS).send(corps).expect(401);
    await request(app.getHttpServer())
      .post(MEDIAS)
      .set(etudiant.entetes)
      .send(corps)
      .expect(403);
    await request(app.getHttpServer())
      .get(`${MEDIAS}/tous`)
      .set(etudiant.entetes)
      .expect(403);
  });
});
