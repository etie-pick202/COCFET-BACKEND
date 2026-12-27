import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationDto } from './pagination.dto';

/** Filtre des listes où l'administration voit plus que le public. */
export class FiltrePublicDto extends PaginationDto {
  @ApiPropertyOptional({
    description:
      'true = rend à un administrateur exactement ce que voit le public. Les ' +
      'pages du site s’en servent : sinon le bureau y croise brouillons et ' +
      'archives, et les croit en ligne.',
  })
  // Un paramètre de requête arrive en chaîne, et toute chaîne non vide est vraie.
  @Transform(
    ({ value }: { value: unknown }) => value === 'true' || value === true,
  )
  @IsBoolean()
  @IsOptional()
  vuePublique?: boolean;
}
