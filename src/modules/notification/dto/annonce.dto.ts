import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { Role } from '../../../common/enums/role.enum';
import { TypeNotification } from '../entities/notification.entity';
import { DiffuserNotificationDto } from './notification.dto';

/** Une diffusion, et l'heure à laquelle elle doit partir. */
export class ProgrammerAnnonceDto extends DiffuserNotificationDto {
  @ApiProperty({
    example: '2027-01-15T17:30:00.000Z',
    description: 'Heure d’envoi, à la minute près. Doit être à venir.',
  })
  @IsDateString()
  programmeeLe: string;
}

export class AnnonceExposee {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: TypeNotification })
  type: TypeNotification;

  @ApiProperty()
  titre: string;

  @ApiProperty()
  message: string;

  @ApiProperty({ type: String, nullable: true })
  lien: string | null;

  @ApiProperty({ enum: Role, isArray: true })
  roles: Role[];

  @ApiProperty({ type: Number, nullable: true })
  promotion: number | null;

  @ApiProperty()
  finissantsSeulement: boolean;

  @ApiProperty({ format: 'date-time' })
  programmeeLe: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  envoyeeLe: Date | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Nul sur une annonce partie : l’envoi a échoué.',
  })
  destinataires: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'Awa Ndiaye' })
  auteur: string | null;

  @ApiProperty({
    description: 'Le demandeur peut-il encore la modifier ou l’annuler ?',
  })
  modifiable: boolean;
}
