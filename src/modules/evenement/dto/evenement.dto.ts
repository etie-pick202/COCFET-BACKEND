import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CHOIX_MAX, OPTIONS_MAX } from '../options';
import { PrecisionDate } from '../precision-date';
import { FiltrePublicDto } from '../../../common/pagination';
import {
  ControleAcces,
  StatutEvenement,
  TypeEvenement,
} from '../entities/evenement.entity';

export class ChoixOptionDto {
  @ApiProperty({ example: 'XL' })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  valeur: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 30,
    description:
      'Nombre maximal d’inscrits à choisir cette valeur. Absent ou nul : illimité.',
  })
  @ValidateIf((_, valeur) => valeur !== null && valeur !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  @IsOptional()
  stock?: number | null;
}

export class OptionEvenementDto {
  @ApiProperty({ example: 'Taille de T-shirt' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  libelle: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Vrai : on ne peut pas s’inscrire sans répondre.',
  })
  @IsBoolean()
  @IsOptional()
  obligatoire?: boolean;

  @ApiProperty({ type: [ChoixOptionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CHOIX_MAX)
  @ValidateNested({ each: true })
  @Type(() => ChoixOptionDto)
  choix: ChoixOptionDto[];
}

export class CreerEvenementDto {
  @ApiProperty({ example: 'Gala des finissants 2027' })
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  titre: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description: string;

  @ApiProperty({ example: '2027-08-12T18:00:00.000Z' })
  @IsDateString()
  dateDebut: string;

  @ApiPropertyOptional({ example: '2027-08-12T23:00:00.000Z' })
  @IsDateString()
  @IsOptional()
  dateFin?: string;

  @ApiPropertyOptional({
    enum: PrecisionDate,
    default: PrecisionDate.HEURE,
    description:
      'JOUR ou MOIS tant que l’heure, ou le jour, n’est pas fixé. La ' +
      'billetterie reste alors fermée.',
  })
  @IsEnum(PrecisionDate)
  @IsOptional()
  precisionDate?: PrecisionDate;

  @ApiProperty({ example: 'Campus UCAC-ICAM, Douala' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  lieu: string;

  @ApiPropertyOptional({ example: 'https://maps.example/xyz' })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  @IsOptional()
  lieuUrl?: string;

  @ApiPropertyOptional({ enum: TypeEvenement, default: TypeEvenement.GRATUIT })
  @IsEnum(TypeEvenement)
  @IsOptional()
  type?: TypeEvenement;

  /**
   * Tarifs en FCFA. Entiers : la devise n'a pas de sous-unité, et une décimale
   * produirait un écart silencieux avec le relevé du prestataire de paiement.
   */
  @ApiPropertyOptional({ example: 5000, description: 'FCFA, entier.' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  prixCampus?: number;

  @ApiPropertyOptional({ example: 10000, description: 'FCFA, entier.' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  prixExterne?: number;

  @ApiPropertyOptional({
    example: 200,
    description: '0 signifie « sans limite ».',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  capaciteMax?: number;

  @ApiPropertyOptional({
    enum: ControleAcces,
    default: ControleAcces.QR_FIXE,
    description:
      'AUCUN : aucun billet n’est émis, l’inscription sert à compter. ' +
      'QR_FIXE : billet envoyé par email, présentable hors ligne. ' +
      'QR_TOURNANT : code renouvelé toutes les 30 s dans l’application, ni ' +
      'téléchargeable ni envoyé — une capture d’écran transmise arrive ' +
      'périmée, au prix d’exiger du réseau à l’entrée.',
  })
  @IsEnum(ControleAcces)
  @IsOptional()
  controleAcces?: ControleAcces;

  @ApiPropertyOptional({ description: 'Clé de l’objet dans le stockage.' })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  imageCouverture?: string;

  @ApiPropertyOptional({
    default: false,
    description:
      'Vrai : un inscrit peut deposer une capture de paiement, soumise a la ' +
      'validation de la tresorerie. Ferme par defaut — ouvrir partout ' +
      'exposerait chaque inscription a une preuve fabriquee.',
  })
  @IsBoolean()
  @IsOptional()
  accepteJustificatif?: boolean;

  @ApiPropertyOptional({
    type: [OptionEvenementDto],
    description:
      'Choix demandés à chaque inscrit avant le paiement (taille de T-shirt, ' +
      'menu…), chacun avec un stock facultatif par valeur. Tableau vide : ' +
      'aucune option.',
  })
  @IsArray()
  @ArrayMaxSize(OPTIONS_MAX)
  @ValidateNested({ each: true })
  @Type(() => OptionEvenementDto)
  @IsOptional()
  options?: OptionEvenementDto[];

  @ApiPropertyOptional({
    default: 3,
    description:
      'Les choix se figent ce nombre de jours avant le début de l’événement.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  @IsOptional()
  optionsFigeesAvantJours?: number;

  @ApiPropertyOptional({
    default: true,
    description:
      'Faux : l’événement est seulement annoncé, l’inscription s’ouvrira plus tard.',
  })
  @IsBoolean()
  @IsOptional()
  billetterieOuverte?: boolean;
}

/** Au-delà, une saisie d'un seul tenant n'est plus relisible. */
export const PROGRAMME_MAX = 60;

export class CreerProgrammeDto {
  @ApiProperty({ type: [CreerEvenementDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PROGRAMME_MAX)
  @ValidateNested({ each: true })
  @Type(() => CreerEvenementDto)
  evenements: CreerEvenementDto[];

  @ApiPropertyOptional({
    default: false,
    description:
      'Vrai : tout est publié d’un coup, avec une seule notification.',
  })
  @IsBoolean()
  @IsOptional()
  publier?: boolean;
}

export class PublierLotDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  ids: string[];
}

export class OuvrirBilletterieDto {
  @ApiPropertyOptional({
    default: true,
    description: 'Faux : la billetterie s’ouvre sans prévenir personne.',
  })
  @IsBoolean()
  @IsOptional()
  prevenir?: boolean;
}

export class AnnulerEvenementDto {
  @ApiPropertyOptional({
    example: 'Reporté à une date ultérieure.',
    description: 'Affiché au public et envoyé aux inscrits.',
  })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  motif?: string;
}

/**
 * Tous les champs deviennent facultatifs, sauf le statut : il ne se modifie
 * que par les endpoints dédiés, qui portent chacun leurs propres contrôles. La
 * billetterie aussi : l'ouvrir prévient les gens.
 */
export class MettreAJourEvenementDto extends PartialType(
  OmitType(CreerEvenementDto, ['billetterieOuverte'] as const),
) {}

export class FiltreEvenementDto extends FiltrePublicDto {
  @ApiPropertyOptional({ enum: TypeEvenement })
  @IsEnum(TypeEvenement)
  @IsOptional()
  type?: TypeEvenement;

  @ApiPropertyOptional({
    enum: StatutEvenement,
    description:
      'Le public ne voit que les événements publiés ou annulés ; tout autre ' +
      'statut demandé par lui est ignoré.',
  })
  @IsEnum(StatutEvenement)
  @IsOptional()
  statut?: StatutEvenement;

  @ApiPropertyOptional({
    description: 'true = uniquement les événements à venir.',
  })
  // Un paramètre de requête arrive en chaîne : sans cette transformation,
  // « false » serait vrai puisque toute chaîne non vide l'est.
  @Transform(
    ({ value }: { value: unknown }) => value === 'true' || value === true,
  )
  @IsBoolean()
  @IsOptional()
  aVenir?: boolean;

  @ApiPropertyOptional({ description: 'Recherche sur le titre et le lieu.' })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  recherche?: string;
}

/** Ce que l'API renvoie en plus de l'entité, calculé pour le demandeur. */
export class EvenementAvecTarif {
  @ApiProperty({
    example: 5000,
    description:
      'En FCFA. Ne découle pas du rôle mais de la promotion : un ancien reste ' +
      'STUDENT et paie pourtant le tarif externe.',
  })
  prixApplicable: number;

  @ApiProperty({
    description: 'Vrai si le demandeur bénéficie du tarif campus.',
  })
  tarifCampus: boolean;

  @ApiProperty({
    example: 42,
    nullable: true,
    description: 'Nul quand la capacité est illimitée.',
  })
  placesRestantes: number | null;

  @ApiProperty()
  complet: boolean;
}
