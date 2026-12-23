import { BadRequestException } from '@nestjs/common';
import type { User } from '../user/entities/user.entity';
import {
  conditionSql,
  estDestinataire,
  libelleAudience,
  normaliserAudience,
  type Audience,
} from './cible';
import { CibleSondage } from './entities/sondage.entity';

const personne = (
  promotion: number | null,
  isFinissant = false,
): Pick<User, 'promotion' | 'isFinissant'> => ({ promotion, isFinissant });

const audience = (
  cibles: CibleSondage[],
  promotions: number[] = [],
): Audience => ({ cibles, promotions });

/** Mandat en cours : la promotion 2027 termine. */
const MANDAT = 2027;

describe('estDestinataire', () => {
  it('« tous » inclut les personnes extérieures au campus', () => {
    const tous = audience([CibleSondage.TOUS]);

    expect(estDestinataire(personne(null), tous, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2027), tous, MANDAT)).toBe(true);
  });

  it('« campus » vise quiconque a une promotion', () => {
    const campus = audience([CibleSondage.CAMPUS]);

    expect(estDestinataire(personne(2030), campus, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2020), campus, MANDAT)).toBe(true);
    expect(estDestinataire(personne(null), campus, MANDAT)).toBe(false);
  });

  it('« finissant » suit le statut calculé, non l’année', () => {
    const finissants = audience([CibleSondage.FINISSANT]);

    expect(estDestinataire(personne(2027, true), finissants, MANDAT)).toBe(
      true,
    );
    expect(estDestinataire(personne(2027, false), finissants, MANDAT)).toBe(
      false,
    );
    expect(estDestinataire(personne(null), finissants, MANDAT)).toBe(false);
  });

  it('« promotion » vise les années listées, et elles seules', () => {
    const deux = audience([CibleSondage.PROMOTION], [2027, 2028]);

    expect(estDestinataire(personne(2027), deux, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2028), deux, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2029), deux, MANDAT)).toBe(false);
    expect(estDestinataire(personne(null), deux, MANDAT)).toBe(false);
  });

  it('« promotion » sans année ne vise personne', () => {
    expect(
      estDestinataire(
        personne(2027),
        audience([CibleSondage.PROMOTION]),
        MANDAT,
      ),
    ).toBe(false);
  });

  describe('« alumni »', () => {
    const alumni = audience([CibleSondage.ALUMNI]);

    it('vise les promotions antérieures au mandat', () => {
      expect(estDestinataire(personne(2026), alumni, MANDAT)).toBe(true);
      expect(estDestinataire(personne(2015), alumni, MANDAT)).toBe(true);
    });

    it('exclut la promotion du mandat et les suivantes', () => {
      expect(estDestinataire(personne(2027), alumni, MANDAT)).toBe(false);
      expect(estDestinataire(personne(2028), alumni, MANDAT)).toBe(false);
    });

    it('exclut les personnes sans promotion', () => {
      expect(estDestinataire(personne(null), alumni, MANDAT)).toBe(false);
    });

    it('est ignoré sans mandat actif, faute de repère', () => {
      expect(estDestinataire(personne(2015), alumni, null)).toBe(false);
    });
  });

  it('« externe » vise les personnes sans promotion', () => {
    const externes = audience([CibleSondage.EXTERNE]);

    expect(estDestinataire(personne(null), externes, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2027), externes, MANDAT)).toBe(false);
  });

  it('cumule les cibles', () => {
    const mixte = audience([
      CibleSondage.FINISSANT,
      CibleSondage.ALUMNI,
      CibleSondage.EXTERNE,
    ]);

    expect(estDestinataire(personne(2027, true), mixte, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2020), mixte, MANDAT)).toBe(true);
    expect(estDestinataire(personne(null), mixte, MANDAT)).toBe(true);
    expect(estDestinataire(personne(2028), mixte, MANDAT)).toBe(false);
  });
});

describe('conditionSql', () => {
  it('« tous » n’impose aucune condition', () => {
    expect(conditionSql(audience([CibleSondage.TOUS]), MANDAT)).toEqual({
      sql: 'TRUE',
      parametres: {},
    });
  });

  it('joint les cibles par OR, avec leurs paramètres', () => {
    const condition = conditionSql(
      audience(
        [
          CibleSondage.FINISSANT,
          CibleSondage.PROMOTION,
          CibleSondage.ALUMNI,
          CibleSondage.EXTERNE,
        ],
        [2028],
      ),
      MANDAT,
    );

    expect(condition?.sql).toBe(
      '(u.is_finissant = true OR u.promotion IN (:...promotionsVisees) OR ' +
        '(u.promotion IS NOT NULL AND u.promotion < :anneeMandat) OR ' +
        'u.promotion IS NULL)',
    );
    expect(condition?.parametres).toEqual({
      promotionsVisees: [2028],
      anneeMandat: MANDAT,
    });
  });

  it('écarte les alumni sans mandat actif', () => {
    expect(conditionSql(audience([CibleSondage.ALUMNI]), null)).toBeNull();
    expect(
      conditionSql(audience([CibleSondage.ALUMNI, CibleSondage.CAMPUS]), null)
        ?.sql,
    ).toBe('(u.promotion IS NOT NULL)');
  });

  it('ne vise personne pour des promotions vides', () => {
    expect(conditionSql(audience([CibleSondage.PROMOTION]), MANDAT)).toBeNull();
  });
});

describe('normaliserAudience', () => {
  it('retire les doublons et trie les promotions', () => {
    expect(
      normaliserAudience(
        [CibleSondage.PROMOTION, CibleSondage.PROMOTION],
        [2029, 2027, 2029],
      ),
    ).toEqual({ cibles: [CibleSondage.PROMOTION], promotions: [2027, 2029] });
  });

  it('ignore des promotions orphelines', () => {
    expect(normaliserAudience([CibleSondage.FINISSANT], [2027])).toEqual({
      cibles: [CibleSondage.FINISSANT],
      promotions: [],
    });
  });

  it('refuse une audience vide', () => {
    expect(() => normaliserAudience([], [])).toThrow(BadRequestException);
  });

  it('refuse « tous » avec une autre cible, mais accepte « tous » seul', () => {
    expect(() =>
      normaliserAudience([CibleSondage.TOUS, CibleSondage.EXTERNE], []),
    ).toThrow('couvre déjà tout le monde');
    expect(normaliserAudience([CibleSondage.TOUS], [])).toEqual({
      cibles: [CibleSondage.TOUS],
      promotions: [],
    });
  });

  it('refuse des promotions visées sans promotion', () => {
    expect(() => normaliserAudience([CibleSondage.PROMOTION], [])).toThrow(
      'au moins une promotion',
    );
  });
});

describe('libelleAudience', () => {
  it.each([
    [audience([CibleSondage.CAMPUS]), 'aux membres du campus'],
    [audience([CibleSondage.FINISSANT]), 'aux finissants'],
    [audience([CibleSondage.PROMOTION], [2027]), 'à la promotion 2027'],
    [
      audience([CibleSondage.PROMOTION], [2027, 2028]),
      'aux promotions 2027 et 2028',
    ],
    [
      audience([CibleSondage.PROMOTION], [2026, 2027, 2028]),
      'aux promotions 2026, 2027 et 2028',
    ],
    [audience([CibleSondage.ALUMNI]), 'aux alumni'],
    [audience([CibleSondage.EXTERNE]), 'aux personnes extérieures au campus'],
    [
      audience([CibleSondage.FINISSANT, CibleSondage.ALUMNI]),
      'aux finissants ou aux alumni',
    ],
    [
      audience(
        [CibleSondage.FINISSANT, CibleSondage.PROMOTION, CibleSondage.ALUMNI],
        [2028],
      ),
      'aux finissants, à la promotion 2028 ou aux alumni',
    ],
  ])('formule %j', (cible, attendu) => {
    expect(libelleAudience(cible)).toBe(attendu);
  });
});
