import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { Evenement } from '../../evenement/entities/evenement.entity';
import { OptionSondage } from './option-sondage.entity';

export enum TypeSondage {
  CHOIX_UNIQUE = 'CHOIX_UNIQUE',
  CHOIX_MULTIPLE = 'CHOIX_MULTIPLE',
}

export enum StatutSondage {
  BROUILLON = 'BROUILLON',
  ACTIF = 'ACTIF',
  CLOS = 'CLOS',
}

/**
 * À qui s'adresse un sondage. Cumulable : « finissants » et « alumni » visent
 * les deux publics.
 *
 * Décrit en termes du domaine et non en rôles bruts : « finissant » et
 * « alumni » ne sont pas des rôles mais des statuts déduits de la promotion et
 * du mandat en cours.
 */
export enum CibleSondage {
  /** Tout le monde, y compris les personnes extérieures au campus. */
  TOUS = 'TOUS',
  /** Les membres du campus : quiconque a une promotion. */
  CAMPUS = 'CAMPUS',
  /** La promotion qui termine son cursus (génération active). */
  FINISSANT = 'FINISSANT',
  /** Une ou plusieurs promotions précises, listées dans `promotions`. */
  PROMOTION = 'PROMOTION',
  /** Les anciens : promotion antérieure à celle du mandat en cours. */
  ALUMNI = 'ALUMNI',
  /** Les personnes extérieures au campus, sans promotion. */
  EXTERNE = 'EXTERNE',
}

/** Moment à partir duquel les résultats deviennent visibles des votants. */
export enum VisibiliteResultats {
  TOUJOURS = 'TOUJOURS',
  APRES_VOTE = 'APRES_VOTE',
  APRES_DEADLINE = 'APRES_DEADLINE',
}

@Entity('sondages')
export class Sondage extends BaseEntity {
  @Column()
  titre: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @OneToMany(() => OptionSondage, (option) => option.sondage, { cascade: true })
  options: OptionSondage[];

  @Column({
    type: 'enum',
    enum: TypeSondage,
    default: TypeSondage.CHOIX_UNIQUE,
  })
  type: TypeSondage;

  /** Si vrai, le vote n'est pas rattaché à son auteur. */
  @Column({ name: 'is_anonyme', default: false })
  isAnonyme: boolean;

  @Column({ type: 'timestamptz' })
  deadline: Date;

  @Column({
    name: 'visibilite_resultats',
    type: 'enum',
    enum: VisibiliteResultats,
    default: VisibiliteResultats.APRES_VOTE,
  })
  visibiliteResultats: VisibiliteResultats;

  @Column({
    type: 'enum',
    enum: StatutSondage,
    default: StatutSondage.BROUILLON,
  })
  statut: StatutSondage;

  /** Dénormalisé pour le calcul des pourcentages sans agrégation. */
  @Column({ name: 'total_votes', type: 'int', default: 0 })
  totalVotes: number;

  /**
   * À qui le sondage s'adresse. Décide qui peut voter et qui est prévenu à
   * l'ouverture. Par défaut le campus, comme l'ancien `campusUniquement`.
   */
  @Column({ type: 'jsonb', default: () => `'["CAMPUS"]'` })
  cibles: CibleSondage[];

  /** Années de sortie visées, avec la cible `PROMOTION` ; vide sinon. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  promotions: number[];

  /**
   * Événement que le sondage accompagne : choix du thème d'un gala, du menu,
   * de la date d'une sortie.
   *
   * `SET NULL` plutôt que `CASCADE` : supprimer un événement ne doit pas
   * emporter la consultation qui l'a préparé. Les voix exprimées restent une
   * décision du bureau, même si l'événement n'a finalement pas eu lieu.
   */
  @Index('IDX_sondage_evenement')
  @ManyToOne(() => Evenement, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'evenement_id',
    foreignKeyConstraintName: 'FK_sondage_evenement',
  })
  evenement: Evenement | null;
}
