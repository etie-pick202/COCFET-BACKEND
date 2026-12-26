import { ApiProperty } from '@nestjs/swagger';
import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

export enum TypeMediaAccueil {
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
}

/** Une photo ou une vidéo du carrousel de la page d'accueil. */
@Entity('medias_accueil')
export class MediaAccueil extends BaseEntity {
  @ApiProperty({ enum: TypeMediaAccueil })
  @Column({ type: 'enum', enum: TypeMediaAccueil })
  type: TypeMediaAccueil;

  /** Clé de stockage : « accueil/ » pour une image, « videos/ » pour une vidéo. */
  @ApiProperty()
  @Column({ type: 'varchar', length: 300 })
  cle: string;

  @ApiProperty({ type: String, nullable: true })
  @Column({ type: 'varchar', length: 120, nullable: true })
  legende: string | null;

  /** Rang d'affichage, du plus petit au plus grand. */
  @ApiProperty()
  @Column({ type: 'int', default: 0 })
  ordre: number;

  /** Un média masqué reste enregistré, sans paraître sur l'accueil. */
  @ApiProperty()
  @Column({ default: true })
  visible: boolean;
}
