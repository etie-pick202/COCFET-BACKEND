import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { FiltrePublicDto } from '../../../common/pagination';
import { AudienceArticle, StatutArticle } from '../entities/article.entity';

export class CreerArticleDto {
  @ApiProperty({ example: 'Retour sur le gala des finissants' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  titre: string;

  @ApiProperty({ description: 'Corps de l’article.' })
  @IsString()
  @MinLength(10)
  @MaxLength(50_000)
  contenu: string;

  @ApiPropertyOptional({
    description:
      'Résumé affiché dans les listes. Déduit du contenu s’il est omis : une ' +
      'liste d’articles sans accroche n’invite personne à cliquer.',
  })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  extrait?: string;

  @ApiPropertyOptional({ description: 'Clé de l’objet dans le stockage.' })
  @IsString()
  @MaxLength(300)
  @IsOptional()
  imageCouverture?: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Clé d’une vidéo déposée par POST /fichiers/video. Couverture animée : ' +
      'elle se lance au survol dans la liste, et en boucle dans l’article. ' +
      'Null pour la retirer.',
  })
  @ValidateIf((_, valeur) => valeur !== null && valeur !== undefined)
  @IsString()
  @MaxLength(300)
  @Matches(/^videos\/[A-Za-z0-9._-]+$/, {
    message: 'La clé doit désigner une vidéo déposée dans « videos/ ».',
  })
  @IsOptional()
  couvertureVideo?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Clé d’un PDF déposé par POST /fichiers/pdf. Il se feuillette sur la ' +
      'page de l’article, avec un bouton pour le télécharger. Null pour le ' +
      'retirer.',
  })
  @ValidateIf((_, valeur) => valeur !== null && valeur !== undefined)
  @IsString()
  @MaxLength(300)
  @Matches(/^recaps\/[A-Za-z0-9._-]+$/, {
    message: 'La clé doit désigner un PDF déposé dans « recaps/ ».',
  })
  @IsOptional()
  documentPdf?: string | null;

  @ApiPropertyOptional({
    example: 'Vie du campus',
    description:
      'Normalisée à l’écriture : « sport » et « Sport » ne font qu’une ' +
      'catégorie, et l’orthographe déjà utilisée est reprise.',
  })
  @IsString()
  @MaxLength(80)
  @IsOptional()
  categorie?: string;

  @ApiPropertyOptional({
    description: 'Événement que l’article couvre : annonce ou compte rendu.',
  })
  @IsUUID()
  @IsOptional()
  evenementId?: string;

  @ApiPropertyOptional({
    enum: AudienceArticle,
    default: AudienceArticle.TOUS,
    description:
      'À qui annoncer la parution. L’article reste lisible par tous : seule ' +
      'la notification est ciblée.',
  })
  @IsEnum(AudienceArticle)
  @IsOptional()
  audience?: AudienceArticle;

  @ApiPropertyOptional({
    example: 2027,
    description: 'Promotion visée, obligatoire pour l’audience PROMOTION.',
  })
  @IsInt()
  @Min(1990)
  @Max(2100)
  @IsOptional()
  audiencePromotion?: number;

  @ApiPropertyOptional({
    default: true,
    description: 'Les lecteurs connectés peuvent commenter.',
  })
  @IsBoolean()
  @IsOptional()
  commentairesActifs?: boolean;
}

export class PublierCommentaireDto {
  @ApiProperty({ example: 'Merci pour ce beau récapitulatif !' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  contenu: string;
}

/**
 * Tous les champs deviennent facultatifs, sauf le statut : il ne se modifie que
 * par les endpoints dédiés, qui portent chacun leurs propres contrôles.
 */
export class MettreAJourArticleDto extends PartialType(CreerArticleDto) {}

export class PublierArticleDto {
  @ApiPropertyOptional({
    example: '2027-09-01T08:00:00.000Z',
    description:
      'Date de parution. Omise, la publication est immédiate. Dans le futur, ' +
      'l’article est programmé : il reste invisible et la diffusion partira à ' +
      'l’heure dite.',
  })
  @IsDateString()
  @IsOptional()
  le?: string;
}

export class FiltreArticleDto extends FiltrePublicDto {
  @ApiPropertyOptional({ example: 'Vie du campus' })
  @IsString()
  @MaxLength(80)
  @IsOptional()
  categorie?: string;

  @ApiPropertyOptional({
    enum: StatutArticle,
    description:
      'Réservé aux administrateurs. Le public ne voit que les articles parus.',
  })
  @IsEnum(StatutArticle)
  @IsOptional()
  statut?: StatutArticle;

  @ApiPropertyOptional({ description: 'Recherche sur le titre et l’extrait.' })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  recherche?: string;

  @ApiPropertyOptional({
    description: 'Filtre les articles couvrant cet événement.',
  })
  @IsUUID()
  @IsOptional()
  evenementId?: string;

  @ApiPropertyOptional({
    description:
      'Réservé aux administrateurs : true = articles programmés dont l’heure ' +
      'de parution n’est pas encore venue.',
  })
  // Un paramètre de requête arrive en chaîne : sans cette transformation,
  // « false » serait vrai puisque toute chaîne non vide l'est.
  @Transform(
    ({ value }: { value: unknown }) => value === 'true' || value === true,
  )
  @IsOptional()
  programmes?: boolean;
}
