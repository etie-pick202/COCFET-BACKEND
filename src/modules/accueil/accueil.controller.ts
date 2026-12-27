import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../../common/enums/role.enum';
import {
  ApiErreursAuthentification,
  ApiErreurValidation,
  ReponseErreurDto,
} from '../../common/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReserveAuxActionsSensibles } from '../bureau/decorators/privilege.decorator';
import { AccueilService } from './accueil.service';
import {
  AjouterMediaAccueilDto,
  ModifierMediaAccueilDto,
  OrdonnerMediasAccueilDto,
} from './dto/media-accueil.dto';
import { MediaAccueil } from './entities/media-accueil.entity';

@ApiTags('Accueil')
@ApiErreursAuthentification()
@ApiErreurValidation()
@Controller('accueil/medias')
export class AccueilController {
  constructor(private readonly accueil: AccueilService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Carrousel de la page d’accueil',
    description:
      'Photos et vidéos visibles, dans l’ordre. Une liste vide signifie que ' +
      'l’accueil garde sa présentation sans carrousel.',
  })
  @ApiOkResponse({ type: [MediaAccueil] })
  visibles(): Promise<MediaAccueil[]> {
    return this.accueil.visibles();
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Get('tous')
  @ApiOperation({ summary: 'Tous les médias, masqués compris' })
  @ApiOkResponse({ type: [MediaAccueil] })
  tous(): Promise<MediaAccueil[]> {
    return this.accueil.tous();
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post()
  @ApiOperation({
    summary: 'Ajouter un média au carrousel',
    description:
      'Le fichier s’envoie d’abord : POST /fichiers (usage « accueil ») pour ' +
      'une image, POST /fichiers/video pour une vidéo.',
  })
  @ApiCreatedResponse({ type: MediaAccueil })
  ajouter(@Body() dto: AjouterMediaAccueilDto): Promise<MediaAccueil> {
    return this.accueil.ajouter(dto);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Put('ordre')
  @ApiOperation({ summary: 'Réordonner le carrousel' })
  @ApiOkResponse({ type: [MediaAccueil] })
  ordonner(@Body() dto: OrdonnerMediasAccueilDto): Promise<MediaAccueil[]> {
    return this.accueil.ordonner(dto.ids);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Changer la légende, masquer ou montrer' })
  @ApiOkResponse({ type: MediaAccueil })
  @ApiNotFoundResponse({ type: ReponseErreurDto })
  modifier(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModifierMediaAccueilDto,
  ): Promise<MediaAccueil> {
    return this.accueil.modifier(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @ReserveAuxActionsSensibles()
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Retirer un média, fichier compris' })
  @ApiNoContentResponse({ description: 'Média retiré.' })
  @ApiNotFoundResponse({ type: ReponseErreurDto })
  supprimer(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.accueil.supprimer(id);
  }
}
