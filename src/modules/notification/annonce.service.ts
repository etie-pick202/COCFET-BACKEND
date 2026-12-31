import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThanOrEqual, Not, Repository } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { BureauService } from '../bureau/bureau.service';
import { Privilege } from '../bureau/privileges';
import { AnnonceExposee, ProgrammerAnnonceDto } from './dto/annonce.dto';
import { AnnonceProgrammee } from './entities/annonce-programmee.entity';
import { NotificationService } from './notification.service';

type Demandeur = { id: string; role: Role };

const DEJA_PARTIE = 'Cette annonce est déjà partie.';

/** Annonces écrites d'avance, diffusées à l'heure dite. */
@Injectable()
export class AnnonceService {
  private readonly logger = new Logger(AnnonceService.name);
  private static readonly PAR_PASSAGE = 20;
  private static readonly HISTORIQUE = 20;

  constructor(
    @InjectRepository(AnnonceProgrammee)
    private readonly annonces: Repository<AnnonceProgrammee>,
    private readonly notificationService: NotificationService,
    private readonly bureau: BureauService,
  ) {}

  /** Celles à venir, la plus proche d'abord, puis les dernières parties. */
  async lister(demandeur: Demandeur): Promise<AnnonceExposee[]> {
    const [aVenir, parties, habilite] = await Promise.all([
      this.annonces.find({
        where: { envoyeeLe: IsNull() },
        relations: { auteur: true },
        order: { programmeeLe: 'ASC' },
      }),
      this.annonces.find({
        where: { envoyeeLe: Not(IsNull()) },
        relations: { auteur: true },
        order: { envoyeeLe: 'DESC' },
        take: AnnonceService.HISTORIQUE,
      }),
      this.bureau.autorise(demandeur, Privilege.ACTIONS_SENSIBLES),
    ]);

    return [...aVenir, ...parties].map((a) =>
      this.exposer(a, habilite || a.auteur?.id === demandeur.id),
    );
  }

  async programmer(
    dto: ProgrammerAnnonceDto,
    demandeur: Demandeur,
  ): Promise<AnnonceExposee> {
    const { id } = await this.annonces.save(
      this.annonces.create({
        ...this.contenu(dto),
        auteur: { id: demandeur.id },
      }),
    );
    return this.exposer(await this.charger(id), true);
  }

  async modifier(
    id: string,
    dto: ProgrammerAnnonceDto,
    demandeur: Demandeur,
  ): Promise<AnnonceExposee> {
    await this.verifierDroit(id, demandeur);
    // La condition est dans la requête : l'envoi peut survenir entre-temps.
    const { affected } = await this.annonces.update(
      { id, envoyeeLe: IsNull() },
      this.contenu(dto),
    );
    if (!affected) {
      throw new BadRequestException(DEJA_PARTIE);
    }
    return this.exposer(await this.charger(id), true);
  }

  async annuler(id: string, demandeur: Demandeur): Promise<void> {
    await this.verifierDroit(id, demandeur);
    const { affected } = await this.annonces.delete({
      id,
      envoyeeLe: IsNull(),
    });
    if (!affected) {
      throw new BadRequestException(DEJA_PARTIE);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async envoyerLesAnnoncesDues(maintenant = new Date()): Promise<number> {
    const dues = await this.annonces.find({
      where: { envoyeeLe: IsNull(), programmeeLe: LessThanOrEqual(maintenant) },
      order: { programmeeLe: 'ASC' },
      take: AnnonceService.PAR_PASSAGE,
    });

    let envoyees = 0;
    for (const { id } of dues) {
      if (await this.envoyer(id, maintenant)) {
        envoyees++;
      }
    }
    return envoyees;
  }

  /**
   * Réservée **avant** l'envoi, par une mise à jour conditionnelle : ni un
   * redémarrage ni une seconde instance n'enverront deux fois la même annonce.
   */
  private async envoyer(id: string, maintenant: Date): Promise<boolean> {
    const { affected } = await this.annonces.update(
      { id, envoyeeLe: IsNull(), programmeeLe: LessThanOrEqual(maintenant) },
      { envoyeeLe: maintenant },
    );
    if (!affected) {
      return false;
    }

    try {
      // Relue après la réservation : une correction de dernière minute compte.
      const annonce = await this.charger(id);
      const destinataires = await this.notificationService.diffuser({
        type: annonce.type,
        titre: annonce.titre,
        message: annonce.message,
        lien: annonce.lien ?? undefined,
        roles: annonce.roles ?? undefined,
        promotion: annonce.promotion ?? undefined,
        finissantsSeulement: annonce.finissantsSeulement,
      });
      await this.annonces.update(id, { destinataires });
      return true;
    } catch (erreur) {
      this.logger.error(
        `Échec de l'annonce programmée ${id} : ${(erreur as Error).message}`,
      );
      return false;
    }
  }

  private contenu(dto: ProgrammerAnnonceDto) {
    const programmeeLe = new Date(dto.programmeeLe);
    if (programmeeLe.getTime() <= Date.now()) {
      throw new BadRequestException(
        'Choisissez une heure d’envoi qui n’est pas encore passée.',
      );
    }
    return {
      type: dto.type,
      titre: dto.titre,
      message: dto.message,
      lien: dto.lien ?? null,
      roles: dto.roles?.length ? dto.roles : null,
      promotion: dto.promotion ?? null,
      finissantsSeulement: dto.finissantsSeulement ?? false,
      programmeeLe,
    };
  }

  /** On corrige la sienne ; celle d'un collègue demande le droit de supprimer. */
  private async verifierDroit(id: string, demandeur: Demandeur): Promise<void> {
    const annonce = await this.charger(id);
    if (
      annonce.auteur?.id !== demandeur.id &&
      !(await this.bureau.autorise(demandeur, Privilege.ACTIONS_SENSIBLES))
    ) {
      throw new ForbiddenException(
        'Seuls son auteur, la présidence, le secrétariat, la trésorerie et leurs adjoints peuvent modifier ou annuler cette annonce.',
      );
    }
  }

  private async charger(id: string): Promise<AnnonceProgrammee> {
    const annonce = await this.annonces.findOne({
      where: { id },
      relations: { auteur: true },
    });
    if (!annonce) {
      throw new NotFoundException("Cette annonce n'existe pas.");
    }
    return annonce;
  }

  private exposer(a: AnnonceProgrammee, droit: boolean): AnnonceExposee {
    return {
      id: a.id,
      type: a.type,
      titre: a.titre,
      message: a.message,
      lien: a.lien,
      roles: a.roles ?? [],
      promotion: a.promotion,
      finissantsSeulement: a.finissantsSeulement,
      programmeeLe: a.programmeeLe,
      envoyeeLe: a.envoyeeLe,
      destinataires: a.destinataires,
      auteur: a.auteur ? `${a.auteur.firstName} ${a.auteur.lastName}` : null,
      modifiable: droit && !a.envoyeeLe,
    };
  }
}
