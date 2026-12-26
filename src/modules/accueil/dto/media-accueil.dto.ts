import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { TypeMediaAccueil } from '../entities/media-accueil.entity';

/** Au-delà, personne ne fait défiler, et la page s'alourdit pour rien. */
export const MEDIAS_MAX = 12;

export class AjouterMediaAccueilDto {
  @ApiProperty({ enum: TypeMediaAccueil })
  @IsEnum(TypeMediaAccueil)
  type: TypeMediaAccueil;

  @ApiProperty({ description: 'Clé renvoyée par le téléversement.' })
  @IsString()
  @MaxLength(300)
  cle: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  legende?: string;
}

export class ModifierMediaAccueilDto {
  @ApiPropertyOptional({
    maxLength: 120,
    description: 'Une chaîne vide retire la légende.',
  })
  @IsString()
  @MaxLength(120)
  @IsOptional()
  legende?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  visible?: boolean;
}

export class OrdonnerMediasAccueilDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Tous les médias du carrousel, dans l’ordre voulu.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MEDIAS_MAX)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids: string[];
}
