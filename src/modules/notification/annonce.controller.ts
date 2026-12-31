import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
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
import type { Request } from 'express';
import { Role } from '../../common/enums/role.enum';
import {
  ApiErreursAuthentification,
  ApiErreurValidation,
  ReponseErreurDto,
} from '../../common/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { AnnonceService } from './annonce.service';
import { AnnonceExposee, ProgrammerAnnonceDto } from './dto/annonce.dto';

type RequeteAuthentifiee = Request & { user: { id: string; role: Role } };

@ApiTags('Annonces programmées')
@ApiBearerAuth()
@ApiErreursAuthentification()
@ApiErreurValidation()
@Roles(Role.ADMIN)
@Controller('annonces')
export class AnnonceController {
  constructor(private readonly annonceService: AnnonceService) {}

  @Get()
  @ApiOperation({
    summary: 'Lister les annonces à venir et les dernières parties',
  })
  @ApiOkResponse({ type: [AnnonceExposee] })
  lister(@Req() requete: RequeteAuthentifiee): Promise<AnnonceExposee[]> {
    return this.annonceService.lister(requete.user);
  }

  @Post()
  @ApiOperation({
    summary: 'Programmer une annonce',
    description:
      'Même ciblage qu’une diffusion immédiate. Les destinataires sont ' +
      'déterminés à l’heure de l’envoi, pas à celle de la programmation.',
  })
  @ApiCreatedResponse({ type: AnnonceExposee })
  programmer(
    @Req() requete: RequeteAuthentifiee,
    @Body() dto: ProgrammerAnnonceDto,
  ): Promise<AnnonceExposee> {
    return this.annonceService.programmer(dto, requete.user);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Modifier une annonce qui n’est pas partie' })
  @ApiOkResponse({ type: AnnonceExposee })
  @ApiNotFoundResponse({ type: ReponseErreurDto })
  modifier(
    @Req() requete: RequeteAuthentifiee,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProgrammerAnnonceDto,
  ): Promise<AnnonceExposee> {
    return this.annonceService.modifier(id, dto, requete.user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Annuler une annonce qui n’est pas partie' })
  @ApiNoContentResponse({ description: 'Annonce annulée.' })
  @ApiNotFoundResponse({ type: ReponseErreurDto })
  annuler(
    @Req() requete: RequeteAuthentifiee,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.annonceService.annuler(id, requete.user);
  }
}
