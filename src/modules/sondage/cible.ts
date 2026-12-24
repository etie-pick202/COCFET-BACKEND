import { BadRequestException } from '@nestjs/common';
import type { User } from '../user/entities/user.entity';
import { CibleSondage, type Sondage } from './entities/sondage.entity';

/** Ce qui décrit à qui un sondage s'adresse. */
export type Audience = Pick<Sondage, 'cibles' | 'promotions'>;

/** Audience d'un sondage qui n'en précise pas : les membres du campus. */
export const AUDIENCE_PAR_DEFAUT: Audience = {
  cibles: [CibleSondage.CAMPUS],
  promotions: [],
};

/**
 * Cette personne est-elle destinataire du sondage ?
 *
 * Le critère est la **promotion**, jamais le rôle : un membre du bureau est
 * étudiant du campus et doit pouvoir répondre alors que son rôle n'est pas
 * `STUDENT`, et un visiteur extérieur n'a pas de promotion. « Finissant » et
 * « alumni » sont des statuts déduits de la promotion et du mandat en cours,
 * non des rôles.
 *
 * C'est le **même critère** que {@link conditionSql}, appliqué à une personne :
 * l'un décide qui peut voter, l'autre qui est prévenu à l'ouverture.
 *
 * @param anneeMandat année du mandat en cours, ou `null` sans génération
 *   active. L'alumni n'a alors pas de repère : la cible est ignorée plutôt que
 *   devinée.
 */
export function estDestinataire(
  personne: Pick<User, 'promotion' | 'isFinissant'>,
  audience: Audience,
  anneeMandat: number | null,
): boolean {
  return audience.cibles.some((cible) => {
    switch (cible) {
      case CibleSondage.TOUS:
        return true;
      case CibleSondage.CAMPUS:
        return personne.promotion !== null;
      case CibleSondage.FINISSANT:
        return personne.isFinissant;
      case CibleSondage.PROMOTION:
        return (
          personne.promotion !== null &&
          audience.promotions.includes(personne.promotion)
        );
      case CibleSondage.ALUMNI:
        return (
          anneeMandat !== null &&
          personne.promotion !== null &&
          personne.promotion < anneeMandat
        );
      case CibleSondage.EXTERNE:
        return personne.promotion === null;
    }
  });
}

export interface ConditionSql {
  /** Fragment à joindre par `AND`, sur l'alias `u` des utilisateurs. */
  sql: string;
  parametres: Record<string, unknown>;
}

/**
 * Le critère de {@link estDestinataire}, en SQL, pour retrouver les personnes
 * à prévenir sans charger toute la table.
 *
 * Renvoie `null` quand l'audience ne désigne personne (uniquement des alumni
 * sans mandat actif, par exemple) : mieux vaut ne prévenir personne que
 * deviner un public.
 */
export function conditionSql(
  audience: Audience,
  anneeMandat: number | null,
): ConditionSql | null {
  if (audience.cibles.includes(CibleSondage.TOUS)) {
    return { sql: 'TRUE', parametres: {} };
  }

  const conditions: string[] = [];
  const parametres: Record<string, unknown> = {};

  for (const cible of new Set(audience.cibles)) {
    switch (cible) {
      case CibleSondage.TOUS:
        break;
      case CibleSondage.CAMPUS:
        conditions.push('u.promotion IS NOT NULL');
        break;
      case CibleSondage.FINISSANT:
        conditions.push('u.is_finissant = true');
        break;
      case CibleSondage.PROMOTION:
        if (audience.promotions.length > 0) {
          conditions.push('u.promotion IN (:...promotionsVisees)');
          parametres.promotionsVisees = audience.promotions;
        }
        break;
      case CibleSondage.ALUMNI:
        if (anneeMandat !== null) {
          conditions.push(
            '(u.promotion IS NOT NULL AND u.promotion < :anneeMandat)',
          );
          parametres.anneeMandat = anneeMandat;
        }
        break;
      case CibleSondage.EXTERNE:
        conditions.push('u.promotion IS NULL');
        break;
    }
  }

  return conditions.length === 0
    ? null
    : { sql: `(${conditions.join(' OR ')})`, parametres };
}

/**
 * Vérifie et range une audience reçue.
 *
 * - « Tous » couvre déjà tout : le cumuler avec une autre cible est une erreur
 *   de saisie, pas une précision.
 * - La cible « promotion » sans promotion ne désignerait personne.
 * - Des promotions sans la cible « promotion » sont ignorées : un formulaire
 *   qui décoche la case garde souvent sa dernière liste en mémoire.
 *
 * Les doublons disparaissent et les promotions sont triées, pour qu'une même
 * audience s'enregistre toujours de la même façon.
 */
export function normaliserAudience(
  cibles: CibleSondage[],
  promotions: number[],
): Audience {
  const uniques = [...new Set(cibles)];

  if (uniques.length === 0) {
    throw new BadRequestException('Choisissez au moins un public visé.');
  }
  if (uniques.includes(CibleSondage.TOUS) && uniques.length > 1) {
    throw new BadRequestException(
      '« Tous » couvre déjà tout le monde : ne le combinez pas avec une autre cible.',
    );
  }

  const visees = [...new Set(promotions)].sort((a, b) => a - b);

  if (uniques.includes(CibleSondage.PROMOTION)) {
    if (visees.length === 0) {
      throw new BadRequestException(
        'Indiquez au moins une promotion pour viser des promotions.',
      );
    }
    return { cibles: uniques, promotions: visees };
  }

  return { cibles: uniques, promotions: [] };
}

/**
 * Le public, en une phrase qui complète « réservé… » : « aux finissants, à la
 * promotion 2027 ou aux alumni ».
 */
export function libelleAudience(audience: Audience): string {
  const morceaux = audience.cibles.map((cible) => {
    switch (cible) {
      case CibleSondage.TOUS:
        return 'à tous';
      case CibleSondage.CAMPUS:
        return 'aux membres du campus';
      case CibleSondage.FINISSANT:
        return 'aux finissants';
      case CibleSondage.PROMOTION:
        return audience.promotions.length > 1
          ? `aux promotions ${listeAvecEt(audience.promotions)}`
          : `à la promotion ${audience.promotions.join('')}`;
      case CibleSondage.ALUMNI:
        return 'aux alumni';
      case CibleSondage.EXTERNE:
        return 'aux personnes extérieures au campus';
    }
  });

  return listeAvec(morceaux, 'ou');
}

function listeAvecEt(valeurs: number[]): string {
  return listeAvec(valeurs.map(String), 'et');
}

function listeAvec(elements: string[], mot: 'et' | 'ou'): string {
  if (elements.length <= 1) return elements.join('');
  return `${elements.slice(0, -1).join(', ')} ${mot} ${elements[elements.length - 1]}`;
}
