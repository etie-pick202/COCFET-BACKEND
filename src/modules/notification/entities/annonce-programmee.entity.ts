import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { Role } from '../../../common/enums/role.enum';
import { User } from '../../user/entities/user.entity';
import { TypeNotification } from './notification.entity';

/** Une annonce écrite d'avance, que le serveur diffuse à l'heure dite. */
@Entity('annonces_programmees')
export class AnnonceProgrammee extends BaseEntity {
  @Column({ type: 'varchar' })
  type: TypeNotification;

  @Column({ length: 150 })
  titre: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  lien: string | null;

  /** Le ciblage est rejoué à l'envoi : un compte créé entre-temps est compris. */
  @Column({ type: 'simple-array', nullable: true })
  roles: Role[] | null;

  @Column({ type: 'int', nullable: true })
  promotion: number | null;

  @Column({ name: 'finissants_seulement', default: false })
  finissantsSeulement: boolean;

  @Index('IDX_annonces_programmees_dues', { where: '"envoyee_le" IS NULL' })
  @Column({ name: 'programmee_le', type: 'timestamptz' })
  programmeeLe: Date;

  @Column({ name: 'envoyee_le', type: 'timestamptz', nullable: true })
  envoyeeLe: Date | null;

  /** Nul sur une annonce partie : l'envoi a échoué. */
  @Column({ type: 'int', nullable: true })
  destinataires: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'auteur_id',
    foreignKeyConstraintName: 'FK_annonces_programmees_auteur',
  })
  auteur: User | null;
}
