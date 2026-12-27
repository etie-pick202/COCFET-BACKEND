import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { NettoyageFichiers } from '../file/nettoyage-fichiers.service';
import { GenerationService } from '../generation/generation.service';
import { NotificationService } from '../notification/notification.service';
import { User } from '../user/entities/user.entity';
import { OptionSondage } from './entities/option-sondage.entity';
import { ParticipationSondage } from './entities/participation-sondage.entity';
import {
  CibleSondage,
  Sondage,
  StatutSondage,
  TypeSondage,
  VisibiliteResultats,
} from './entities/sondage.entity';
import { Vote } from './entities/vote.entity';
import { SondageService } from './sondage.service';

const DEMAIN = new Date(Date.now() + 86_400_000);
const HIER = new Date(Date.now() - 86_400_000);

const OPTION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OPTION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ETRANGERE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EVENEMENT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

/** Erreur postgres d'unicité, telle que la remonte le pilote. */
const violationUnicite = (): QueryFailedError => {
  const erreur = new QueryFailedError('INSERT', [], new Error('doublon'));
  (erreur as QueryFailedError & { code?: string }).code = '23505';
  return erreur;
};

describe('SondageService', () => {
  let service: SondageService;
  let sondages: {
    findOne: jest.Mock<Promise<Sondage | null>, [unknown]>;
    save: jest.Mock<Promise<Sondage>, [Sondage]>;
    create: jest.Mock<Sondage, [Partial<Sondage>]>;
    update: jest.Mock<Promise<{ affected: number }>, [unknown, unknown]>;
    delete: jest.Mock<Promise<{ affected: number }>, [string]>;
    createQueryBuilder: jest.Mock;
  };
  let votes: { find: jest.Mock };
  let participations: { existsBy: jest.Mock<Promise<boolean>, [unknown]> };
  let gestionnaire: {
    insert: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    increment: jest.Mock;
  };
  let notifierPlusieurs: jest.Mock<
    Promise<number>,
    [User[], Record<string, unknown>]
  >;
  /** Les personnes que la requête des destinataires rendrait. */
  let destinataires: User[];
  let requeteDestinataires: {
    where: jest.Mock;
    andWhere: jest.Mock;
    getMany: jest.Mock;
  };
  let users: { createQueryBuilder: jest.Mock };
  let trouverActive: jest.Mock<Promise<{ annee: number } | null>, []>;

  const votant = (
    promotion: number | null = 2027,
    isFinissant = false,
  ): Pick<User, 'id' | 'promotion' | 'isFinissant'> => ({
    id: '99999999-9999-4999-8999-999999999999',
    promotion,
    isFinissant,
  });

  const sondage = (surcharge: Partial<Sondage> = {}): Sondage =>
    ({
      id: '11111111-1111-4111-8111-111111111111',
      titre: 'Quel thème pour le gala ?',
      statut: StatutSondage.ACTIF,
      type: TypeSondage.CHOIX_UNIQUE,
      isAnonyme: false,
      cibles: [CibleSondage.CAMPUS],
      promotions: [],
      deadline: DEMAIN,
      visibiliteResultats: VisibiliteResultats.APRES_VOTE,
      totalVotes: 4,
      options: [
        { id: OPTION_A, texte: 'Années folles', votes: 3 } as OptionSondage,
        { id: OPTION_B, texte: 'Afrofuturisme', votes: 1 } as OptionSondage,
      ],
      ...surcharge,
    }) as Sondage;

  beforeEach(() => {
    notifierPlusieurs = jest
      .fn<Promise<number>, [User[], Record<string, unknown>]>()
      .mockResolvedValue(1);

    destinataires = [{ id: 'u1' } as User, { id: 'u2' } as User];
    requeteDestinataires = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn(() => Promise.resolve(destinataires)),
    };
    users = { createQueryBuilder: jest.fn(() => requeteDestinataires) };
    // Mandat en cours : la promotion 2027 termine ; 2025 est déjà sortie.
    trouverActive = jest
      .fn<Promise<{ annee: number } | null>, []>()
      .mockResolvedValue({ annee: 2027 });

    gestionnaire = {
      insert: jest.fn(() => Promise.resolve({})),
      save: jest.fn(() => Promise.resolve({ id: 'bulletin-id' })),
      create: jest.fn((_cible: unknown, donnees: unknown) => donnees),
      increment: jest.fn(() => Promise.resolve({})),
    };

    sondages = {
      // Forme `jest.fn<Retour, Arguments>()` : elle donne au mock son type sans
      // exiger une implémentation dont les paramètres resteraient inutilisés.
      findOne: jest
        .fn<Promise<Sondage | null>, [unknown]>()
        .mockResolvedValue(sondage()),
      save: jest.fn((entite: Sondage) => Promise.resolve(entite)),
      create: jest.fn((entite: Partial<Sondage>) => entite as Sondage),
      update: jest
        .fn<Promise<{ affected: number }>, [unknown, unknown]>()
        .mockResolvedValue({ affected: 1 }),
      delete: jest
        .fn<Promise<{ affected: number }>, [string]>()
        .mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };

    participations = {
      existsBy: jest.fn<Promise<boolean>, [unknown]>().mockResolvedValue(false),
    };

    // Depot des bulletins : seul le depouillement nominatif le consulte.
    votes = { find: jest.fn().mockResolvedValue([]) };

    service = new SondageService(
      sondages as unknown as Repository<Sondage>,
      participations as unknown as Repository<ParticipationSondage>,
      votes as unknown as Repository<Vote>,
      {
        transaction: (travail: (g: unknown) => Promise<unknown>) =>
          travail(gestionnaire),
      } as unknown as DataSource,
      { notifierPlusieurs } as unknown as NotificationService,
      { retirer: jest.fn() } as unknown as NettoyageFichiers,
      users as unknown as Repository<User>,
      { trouverActive } as unknown as GenerationService,
    );
  });

  describe('visibilité du sondage', () => {
    it('cache un brouillon au public', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.BROUILLON }),
      );

      await expect(service.trouver('un-id')).rejects.toThrow(NotFoundException);
    });

    it('montre le brouillon à l’administration', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.BROUILLON }),
      );

      await expect(
        service.trouver('un-id', { role: Role.ADMIN }),
      ).resolves.toMatchObject({ statut: StatutSondage.BROUILLON });
    });
  });

  describe('vote', () => {
    it('enregistre participation, bulletin et compteurs en une transaction', async () => {
      await service.voter('un-id', votant(), [OPTION_A]);

      expect(gestionnaire.insert).toHaveBeenCalledWith(
        ParticipationSondage,
        expect.objectContaining({
          sondage: { id: sondage().id },
          user: { id: votant().id },
        }),
      );
      expect(gestionnaire.increment).toHaveBeenCalledWith(
        OptionSondage,
        expect.anything(),
        'votes',
        1,
      );
      expect(gestionnaire.increment).toHaveBeenCalledWith(
        Sondage,
        { id: sondage().id },
        'totalVotes',
        1,
      );
    });

    it('rattache le bulletin au votant sur un sondage nominatif', async () => {
      await service.voter('un-id', votant(), [OPTION_A]);

      expect(gestionnaire.create).toHaveBeenCalledWith(
        Vote,
        expect.objectContaining({ user: { id: votant().id } }),
      );
    });

    it('détache le bulletin du votant sur un sondage anonyme', async () => {
      // C'est toute la différence entre les deux modes : le lien n'existe pas
      // en base, il n'est pas seulement masqué à la lecture.
      sondages.findOne.mockResolvedValue(sondage({ isAnonyme: true }));

      await service.voter('un-id', votant(), [OPTION_A]);

      expect(gestionnaire.create).toHaveBeenCalledWith(
        Vote,
        expect.objectContaining({ user: null }),
      );
      // La participation, elle, reste nominative : c'est elle qui interdit le
      // second vote.
      expect(gestionnaire.insert).toHaveBeenCalledWith(
        ParticipationSondage,
        expect.objectContaining({ user: { id: votant().id } }),
      );
    });

    it('traduit la violation d’unicité en « déjà voté »', async () => {
      // Le double vote est arrêté en base, pas en mémoire : deux requêtes
      // simultanées passeraient toutes deux une vérification préalable.
      gestionnaire.insert.mockRejectedValue(violationUnicite());

      await expect(
        service.voter('un-id', votant(), [OPTION_A]),
      ).rejects.toThrow('Vous avez déjà voté à ce sondage.');
    });

    it('laisse remonter une panne qui n’est pas un doublon', async () => {
      gestionnaire.insert.mockRejectedValue(new Error('base injoignable'));

      await expect(
        service.voter('un-id', votant(), [OPTION_A]),
      ).rejects.toThrow('base injoignable');
    });

    it('refuse un sondage pas encore ouvert', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.BROUILLON }),
      );

      await expect(
        service.voter('un-id', votant(), [OPTION_A]),
      ).rejects.toThrow(ConflictException);
    });

    it('refuse un sondage clos', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.CLOS }),
      );

      await expect(
        service.voter('un-id', votant(), [OPTION_A]),
      ).rejects.toThrow('Ce sondage est clos.');
    });

    it('refuse un vote après la date limite, même sans clôture manuelle', async () => {
      sondages.findOne.mockResolvedValue(sondage({ deadline: HIER }));

      await expect(
        service.voter('un-id', votant(), [OPTION_A]),
      ).rejects.toThrow('La date limite de ce sondage est passée.');
    });

    it('refuse un extérieur sur un sondage réservé au campus', async () => {
      await expect(
        service.voter('un-id', votant(null), [OPTION_A]),
      ).rejects.toThrow(ForbiddenException);
    });

    it('accepte un membre du bureau, reconnu à sa promotion', async () => {
      // Le critère est la promotion, non le rôle : une administratrice est
      // étudiante du campus et doit pouvoir répondre.
      await expect(
        service.voter('un-id', votant(2027), [OPTION_A]),
      ).resolves.toBeDefined();
    });

    it('accepte un extérieur quand le sondage est ouvert à tous', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ cibles: [CibleSondage.TOUS] }),
      );

      await expect(
        service.voter('un-id', votant(null), [OPTION_A]),
      ).resolves.toBeDefined();
    });

    describe('selon le public visé', () => {
      const viser = (cibles: CibleSondage[], promotions: number[] = []) =>
        sondages.findOne.mockResolvedValue(sondage({ cibles, promotions }));

      it('réserve un sondage aux finissants', async () => {
        viser([CibleSondage.FINISSANT]);

        await expect(
          service.voter('un-id', votant(2027, true), [OPTION_A]),
        ).resolves.toBeDefined();
        await expect(
          service.voter('un-id', votant(2028, false), [OPTION_A]),
        ).rejects.toThrow('Ce sondage est réservé aux finissants.');
      });

      it('réserve un sondage à des promotions précises', async () => {
        viser([CibleSondage.PROMOTION], [2027, 2028]);

        await expect(
          service.voter('un-id', votant(2028), [OPTION_A]),
        ).resolves.toBeDefined();
        await expect(
          service.voter('un-id', votant(2026), [OPTION_A]),
        ).rejects.toThrow('réservé aux promotions 2027 et 2028');
        await expect(
          service.voter('un-id', votant(null), [OPTION_A]),
        ).rejects.toThrow(ForbiddenException);
      });

      it('situe les alumni par rapport au mandat en cours', async () => {
        viser([CibleSondage.ALUMNI]);

        await expect(
          service.voter('un-id', votant(2025), [OPTION_A]),
        ).resolves.toBeDefined();
        // La promotion du mandat est finissante, pas encore alumni.
        await expect(
          service.voter('un-id', votant(2027), [OPTION_A]),
        ).rejects.toThrow('réservé aux alumni');
      });

      it('ne devine pas les alumni sans mandat actif', async () => {
        viser([CibleSondage.ALUMNI]);
        trouverActive.mockResolvedValue(null);

        await expect(
          service.voter('un-id', votant(2020), [OPTION_A]),
        ).rejects.toThrow(ForbiddenException);
      });

      it('réserve un sondage aux externes', async () => {
        viser([CibleSondage.EXTERNE]);

        await expect(
          service.voter('un-id', votant(null), [OPTION_A]),
        ).resolves.toBeDefined();
        await expect(
          service.voter('un-id', votant(2027), [OPTION_A]),
        ).rejects.toThrow('personnes extérieures au campus');
      });

      it('cumule les publics visés', async () => {
        viser([CibleSondage.FINISSANT, CibleSondage.EXTERNE]);

        await expect(
          service.voter('un-id', votant(2027, true), [OPTION_A]),
        ).resolves.toBeDefined();
        await expect(
          service.voter('un-id', votant(null), [OPTION_A]),
        ).resolves.toBeDefined();
        await expect(
          service.voter('un-id', votant(2026), [OPTION_A]),
        ).rejects.toThrow('aux finissants ou aux personnes extérieures');
      });

      it('n’interroge le mandat que pour les alumni', async () => {
        viser([CibleSondage.FINISSANT]);

        await service.voter('un-id', votant(2027, true), [OPTION_A]);

        expect(trouverActive).not.toHaveBeenCalled();
      });
    });

    it('refuse une option étrangère au sondage', async () => {
      // Sans ce contrôle, le vote incrémenterait le compteur d'un autre sondage.
      await expect(
        service.voter('un-id', votant(), [ETRANGERE]),
      ).rejects.toThrow('n’appartient pas à ce sondage');
    });

    it('refuse deux réponses à un sondage à choix unique', async () => {
      await expect(
        service.voter('un-id', votant(), [OPTION_A, OPTION_B]),
      ).rejects.toThrow('qu’une seule réponse');
    });

    it('accepte deux réponses à un sondage à choix multiple', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ type: TypeSondage.CHOIX_MULTIPLE }),
      );

      await service.voter('un-id', votant(), [OPTION_A, OPTION_B]);

      expect(gestionnaire.increment).toHaveBeenCalledWith(
        OptionSondage,
        expect.anything(),
        'votes',
        1,
      );
    });
  });

  describe('dépouillement', () => {
    it('masque les décomptes avant le vote', async () => {
      participations.existsBy.mockResolvedValue(false);

      const resultats = await service.resultats('un-id', votant().id);

      expect(resultats.resultatsVisibles).toBe(false);
      // Nuls, et non omis : un champ absent se confondrait avec un zéro.
      expect(resultats.options.every((o) => o.votes === null)).toBe(true);
      expect(resultats.totalVotes).toBe(4);
    });

    it('révèle les décomptes après le vote', async () => {
      participations.existsBy.mockResolvedValue(true);

      const resultats = await service.resultats('un-id', votant().id);

      expect(resultats.resultatsVisibles).toBe(true);
      expect(resultats.options[0]).toMatchObject({ votes: 3, pourcentage: 75 });
    });

    it('révèle toujours les décomptes quand la visibilité l’autorise', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ visibiliteResultats: VisibiliteResultats.TOUJOURS }),
      );

      await expect(
        service.resultats('un-id', votant().id),
      ).resolves.toMatchObject({ resultatsVisibles: true });
    });

    it('attend la clôture quand la visibilité l’exige', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({
          visibiliteResultats: VisibiliteResultats.APRES_DEADLINE,
        }),
      );
      participations.existsBy.mockResolvedValue(true);

      await expect(
        service.resultats('un-id', votant().id),
      ).resolves.toMatchObject({ resultatsVisibles: false });
    });

    it('ouvre le dépouillement une fois la date limite passée', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({
          visibiliteResultats: VisibiliteResultats.APRES_DEADLINE,
          deadline: HIER,
        }),
      );

      await expect(
        service.resultats('un-id', votant().id),
      ).resolves.toMatchObject({ resultatsVisibles: true });
    });

    it('ne divise pas par zéro sur un sondage sans vote', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({
          totalVotes: 0,
          visibiliteResultats: VisibiliteResultats.TOUJOURS,
          options: [{ id: OPTION_A, texte: 'A', votes: 0 } as OptionSondage],
        }),
      );

      await expect(
        service.resultats('un-id', votant().id),
      ).resolves.toMatchObject({
        options: [expect.objectContaining({ pourcentage: 0 })],
      });
    });
  });

  describe('cycle de vie', () => {
    it('crée en brouillon, avec ses options', async () => {
      await service.creer({
        titre: 'Thème du gala',
        options: [{ texte: 'A' }, { texte: 'B' }],
        deadline: DEMAIN.toISOString(),
      });

      expect(sondages.create).toHaveBeenCalledWith(
        expect.objectContaining({
          statut: StatutSondage.BROUILLON,
          totalVotes: 0,
          options: [
            { texte: 'A', image: null, votes: 0 },
            { texte: 'B', image: null, votes: 0 },
          ],
        }),
      );
    });

    describe('public visé', () => {
      const base = {
        titre: 'Thème du gala',
        options: [{ texte: 'A' }, { texte: 'B' }],
        deadline: DEMAIN.toISOString(),
      };

      it('vise le campus quand rien n’est précisé', async () => {
        await service.creer(base);

        expect(sondages.create).toHaveBeenCalledWith(
          expect.objectContaining({
            cibles: [CibleSondage.CAMPUS],
            promotions: [],
          }),
        );
      });

      it('enregistre les cibles et range les promotions', async () => {
        await service.creer({
          ...base,
          cibles: [CibleSondage.PROMOTION, CibleSondage.ALUMNI],
          promotions: [2028, 2027, 2028],
        });

        expect(sondages.create).toHaveBeenCalledWith(
          expect.objectContaining({
            cibles: [CibleSondage.PROMOTION, CibleSondage.ALUMNI],
            promotions: [2027, 2028],
          }),
        );
      });

      it('refuse « tous » combiné à une autre cible', async () => {
        await expect(
          service.creer({
            ...base,
            cibles: [CibleSondage.TOUS, CibleSondage.FINISSANT],
          }),
        ).rejects.toThrow(BadRequestException);
      });

      it('refuse des promotions visées sans aucune promotion', async () => {
        await expect(
          service.creer({ ...base, cibles: [CibleSondage.PROMOTION] }),
        ).rejects.toThrow('au moins une promotion');
      });

      it('traduit l’ancien booléen quand les cibles sont absentes', async () => {
        await service.creer({ ...base, campusUniquement: false });
        expect(sondages.create).toHaveBeenLastCalledWith(
          expect.objectContaining({ cibles: [CibleSondage.TOUS] }),
        );

        await service.creer({ ...base, campusUniquement: true });
        expect(sondages.create).toHaveBeenLastCalledWith(
          expect.objectContaining({ cibles: [CibleSondage.CAMPUS] }),
        );
      });

      it('laisse les cibles l’emporter sur l’ancien booléen', async () => {
        await service.creer({
          ...base,
          cibles: [CibleSondage.FINISSANT],
          campusUniquement: false,
        });

        expect(sondages.create).toHaveBeenCalledWith(
          expect.objectContaining({ cibles: [CibleSondage.FINISSANT] }),
        );
      });

      it('n’enregistre jamais l’ancien champ, qui n’est plus une colonne', async () => {
        await service.creer({ ...base, campusUniquement: false });

        expect(sondages.create.mock.calls[0][0]).not.toHaveProperty(
          'campusUniquement',
        );
      });
    });

    it('rattache le sondage à un événement quand il est fourni', async () => {
      await service.creer({
        titre: 'Thème du gala',
        options: [{ texte: 'A' }, { texte: 'B' }],
        deadline: DEMAIN.toISOString(),
        evenementId: EVENEMENT,
      });

      expect(sondages.create).toHaveBeenCalledWith(
        expect.objectContaining({ evenement: { id: EVENEMENT } }),
      );
    });

    it('laisse le sondage sans événement quand aucun n’est fourni', async () => {
      await service.creer({
        titre: 'Thème du gala',
        options: [{ texte: 'A' }, { texte: 'B' }],
        deadline: DEMAIN.toISOString(),
      });

      expect(sondages.create.mock.calls[0][0]).not.toHaveProperty('evenement');
    });

    it('détache le sondage de son événement sur un identifiant nul', async () => {
      // `null` détache, l'absence du champ laisse tel quel : les confondre
      // rendrait le détachement impossible.
      await service.mettreAJour('un-id', { evenementId: null });

      expect(sondages.update.mock.calls[0][1]).toMatchObject({
        evenement: null,
      });
    });

    it('ne touche pas au rattachement quand le champ est absent', async () => {
      await service.mettreAJour('un-id', { description: 'Autre chose' });

      expect(sondages.update.mock.calls[0][1]).not.toHaveProperty('evenement');
    });

    it('refuse une date limite invalide', async () => {
      await expect(
        service.creer({
          titre: 'Thème',
          options: [{ texte: 'A' }, { texte: 'B' }],
          deadline: 'pas-une-date',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    describe('annonce de l’ouverture', () => {
      const ouvrirAvec = async (
        cibles: CibleSondage[],
        promotions: number[] = [],
      ) => {
        sondages.findOne.mockResolvedValue(
          sondage({ statut: StatutSondage.BROUILLON, cibles, promotions }),
        );
        await service.activer('un-id');
      };

      it('prévient les personnes visées', async () => {
        await ouvrirAvec([CibleSondage.CAMPUS]);

        expect(notifierPlusieurs).toHaveBeenCalledWith(
          destinataires,
          expect.objectContaining({
            type: 'SONDAGE',
            lien: '/sondages/11111111-1111-4111-8111-111111111111',
          }),
        );
      });

      it('ne prévient que les comptes actifs à l’adresse confirmée', async () => {
        await ouvrirAvec([CibleSondage.CAMPUS]);

        expect(requeteDestinataires.where).toHaveBeenCalledWith(
          'u.is_active = true',
        );
        expect(requeteDestinataires.andWhere).toHaveBeenCalledWith(
          'u.email_verifie_le IS NOT NULL',
        );
      });

      it.each([
        [[CibleSondage.TOUS], 'TRUE'],
        [[CibleSondage.CAMPUS], 'u.promotion IS NOT NULL'],
        [[CibleSondage.FINISSANT], 'u.is_finissant = true'],
        [[CibleSondage.EXTERNE], 'u.promotion IS NULL'],
      ])('traduit %j en critère SQL', async (cibles, attendu) => {
        await ouvrirAvec(cibles);

        expect(requeteDestinataires.andWhere).toHaveBeenCalledWith(
          expect.stringContaining(attendu),
          expect.anything(),
        );
      });

      it('transmet les promotions et l’année du mandat', async () => {
        await ouvrirAvec([CibleSondage.PROMOTION, CibleSondage.ALUMNI], [2027]);

        expect(requeteDestinataires.andWhere).toHaveBeenCalledWith(
          expect.stringContaining('u.promotion IN (:...promotionsVisees)'),
          { promotionsVisees: [2027], anneeMandat: 2027 },
        );
      });

      it('ne prévient personne quand le public n’existe pas', async () => {
        trouverActive.mockResolvedValue(null);

        await ouvrirAvec([CibleSondage.ALUMNI]);

        expect(notifierPlusieurs).not.toHaveBeenCalled();
        // Le sondage s'ouvre quand même : seul l'envoi est sans objet.
        expect(sondages.update).toHaveBeenCalledWith('un-id', {
          statut: StatutSondage.ACTIF,
        });
      });
    });

    it('ne renotifie pas un sondage déjà ouvert', async () => {
      // Une prolongation de la date limite ne doit pas réveiller la promotion.
      await service.activer('un-id');

      expect(notifierPlusieurs).not.toHaveBeenCalled();
      expect(sondages.update).not.toHaveBeenCalled();
    });

    it('refuse d’ouvrir un sondage dont la date limite est passée', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.BROUILLON, deadline: HIER }),
      );

      await expect(service.activer('un-id')).rejects.toThrow(
        'prolongez-la avant d’ouvrir le vote',
      );
    });

    it('refuse de rouvrir un sondage clos', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.CLOS }),
      );

      await expect(service.activer('un-id')).rejects.toThrow(
        'invaliderait son dépouillement',
      );
    });

    it('refuse de supprimer un sondage voté et pas encore clos', async () => {
      await expect(service.supprimer('un-id')).rejects.toThrow(
        'clôturez-le avant de le supprimer',
      );
      expect(sondages.delete).not.toHaveBeenCalled();
    });

    it('supprime un sondage clos, même voté', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.CLOS, totalVotes: 12 }),
      );

      await service.supprimer('un-id');

      expect(sondages.delete).toHaveBeenCalledWith('un-id');
    });

    it('supprime un sondage sans vote', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.BROUILLON, totalVotes: 0 }),
      );

      await service.supprimer('un-id');

      expect(sondages.delete).toHaveBeenCalledWith('un-id');
    });

    describe('modification du public visé', () => {
      it('change les cibles en gardant les promotions déjà enregistrées', async () => {
        sondages.findOne.mockResolvedValue(
          sondage({
            statut: StatutSondage.BROUILLON,
            cibles: [CibleSondage.PROMOTION],
            promotions: [2027],
          }),
        );

        await service.mettreAJour('un-id', {
          cibles: [CibleSondage.PROMOTION, CibleSondage.ALUMNI],
        });

        expect(sondages.update).toHaveBeenCalledWith(
          'un-id',
          expect.objectContaining({
            cibles: [CibleSondage.PROMOTION, CibleSondage.ALUMNI],
            promotions: [2027],
          }),
        );
      });

      it('vide les promotions quand la cible promotion disparaît', async () => {
        sondages.findOne.mockResolvedValue(
          sondage({
            cibles: [CibleSondage.PROMOTION],
            promotions: [2027],
          }),
        );

        await service.mettreAJour('un-id', {
          cibles: [CibleSondage.FINISSANT],
        });

        expect(sondages.update).toHaveBeenCalledWith(
          'un-id',
          expect.objectContaining({
            cibles: [CibleSondage.FINISSANT],
            promotions: [],
          }),
        );
      });

      it('ne touche pas au public quand la requête n’en parle pas', async () => {
        await service.mettreAJour('un-id', { description: 'Autre chose' });

        const donnees = sondages.update.mock.calls[0][1] as Record<
          string,
          unknown
        >;
        expect(donnees).not.toHaveProperty('cibles');
        expect(donnees).not.toHaveProperty('promotions');
        expect(donnees).not.toHaveProperty('campusUniquement');
      });

      it('traduit l’ancien booléen sans l’enregistrer tel quel', async () => {
        await service.mettreAJour('un-id', { campusUniquement: false });

        const donnees = sondages.update.mock.calls[0][1] as Record<
          string,
          unknown
        >;
        expect(donnees.cibles).toEqual([CibleSondage.TOUS]);
        expect(donnees).not.toHaveProperty('campusUniquement');
      });

      it('refuse un public invalide', async () => {
        await expect(
          service.mettreAJour('un-id', {
            cibles: [CibleSondage.TOUS, CibleSondage.ALUMNI],
          }),
        ).rejects.toThrow(BadRequestException);
      });
    });

    it('refuse de retoucher un sondage clos', async () => {
      sondages.findOne.mockResolvedValue(
        sondage({ statut: StatutSondage.CLOS }),
      );

      await expect(
        service.mettreAJour('un-id', { description: 'Autre chose' }),
      ).rejects.toThrow('ne se retouche plus');
    });
  });
});
