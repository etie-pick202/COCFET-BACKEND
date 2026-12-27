import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, MoreThan, Repository } from 'typeorm';
import { Role, estAdministrateur } from '../../common/enums/role.enum';
import { beneficieDuTarifCampus } from '../../common/identite/identite-campus';
import { paginer, ResultatPagine, triAutorise } from '../../common/pagination';
import {
  Inscription,
  StatutInscription,
} from '../billetterie/entities/inscription.entity';
import { BureauService } from '../bureau/bureau.service';
import { Privilege } from '../bureau/privileges';
import { GenerationService } from '../generation/generation.service';
import { TypeNotification } from '../notification/entities/notification.entity';
import { NotificationService } from '../notification/notification.service';
import { User } from '../user/entities/user.entity';
import {
  CreerEvenementDto,
  CreerProgrammeDto,
  EvenementAvecTarif,
  FiltreEvenementDto,
  MettreAJourEvenementDto,
} from './dto/evenement.dto';
import {
  Evenement,
  StatutEvenement,
  TypeEvenement,
} from './entities/evenement.entity';
import { NettoyageFichiers } from '../file/nettoyage-fichiers.service';
import {
  conflitsAvecLesChoix,
  lireUtilisations,
  normaliserOptions,
} from './options';
import { calerDates, direLaDate, PrecisionDate } from './precision-date';

/**
 * Ce que tout le monde peut voir. Un annulé en fait partie : le faire
 * disparaître laisserait croire à une erreur, ou à un événement maintenu.
 */
const STATUTS_PUBLICS: readonly StatutEvenement[] = [
  StatutEvenement.PUBLIE,
  StatutEvenement.ANNULE,
];

const HEURE_REQUISE =
  'Fixez d’abord la date et l’heure : le billet et les rappels les annoncent.';

/** Qui fait la demande : le passé ne s'écrit pas avec le seul rôle. */
type Demandeur = { id: string; role: Role };

const TRIS_AUTORISES = ['dateDebut', 'createdAt', 'titre'] as const;

@Injectable()
export class EvenementService {
  private readonly logger = new Logger(EvenementService.name);

  constructor(
    @InjectRepository(Evenement)
    private readonly evenements: Repository<Evenement>,
    private readonly generationService: GenerationService,
    private readonly notificationService: NotificationService,
    private readonly nettoyage: NettoyageFichiers,
    private readonly bureau: BureauService,
  ) {}

  // ─────────────────────────────  Lecture  ──────────────────────────────

  /**
   * Liste les événements.
   *
   * Un non-administrateur ne voit que les événements **publiés ou annulés**,
   * quel que soit le filtre qu'il envoie : un brouillon porte des tarifs et des dates
   * encore en discussion, et une archive n'a plus vocation à être proposée.
   */
  async lister(
    filtre: FiltreEvenementDto,
    demandeur?: { role: Role },
  ): Promise<ResultatPagine<Evenement>> {
    const administrateur =
      estAdministrateur(demandeur?.role) && !filtre.vuePublique;
    const tri = triAutorise(filtre.tri, TRIS_AUTORISES, 'dateDebut');

    const requete = this.evenements
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.sponsors', 'sponsor');

    if (administrateur) {
      if (filtre.statut) {
        requete.andWhere('e.statut = :statut', { statut: filtre.statut });
      }
    } else {
      requete.andWhere('e.statut IN (:...visibles)', {
        visibles:
          filtre.statut && STATUTS_PUBLICS.includes(filtre.statut)
            ? [filtre.statut]
            : STATUTS_PUBLICS,
      });
    }

    if (filtre.type) {
      requete.andWhere('e.type = :type', { type: filtre.type });
    }
    if (filtre.aVenir) {
      requete.andWhere('e.date_debut > :maintenant', {
        maintenant: new Date(),
      });
    }
    if (filtre.recherche) {
      // Paramétré, jamais concaténé : la valeur vient du client.
      const motif = `%${filtre.recherche}%`;
      requete.andWhere(
        new Brackets((q) =>
          q
            .where('e.titre ILIKE :motif', { motif })
            .orWhere('e.lieu ILIKE :motif', { motif }),
        ),
      );
    }

    requete
      .orderBy(`e.${tri}`, filtre.ordre)
      .skip(filtre.sauter)
      .take(filtre.limite);

    return paginer(await requete.getManyAndCount(), filtre);
  }

  async trouver(id: string, demandeur?: { role: Role }): Promise<Evenement> {
    const evenement = await this.evenements.findOne({
      where: { id },
      relations: { sponsors: true, generation: true },
    });

    if (!evenement) {
      throw new NotFoundException("Cet événement n'existe pas.");
    }

    if (
      !STATUTS_PUBLICS.includes(evenement.statut) &&
      !estAdministrateur(demandeur?.role)
    ) {
      // Même réponse qu'un identifiant inconnu : distinguer les deux
      // révélerait l'existence d'un brouillon, avec son titre dans l'URL.
      throw new NotFoundException("Cet événement n'existe pas.");
    }

    return evenement;
  }

  /**
   * Tarif applicable à une personne donnée, et état des places.
   *
   * Le tarif **ne découle pas du rôle** mais de la promotion : un ancien reste
   * `STUDENT` après son départ, et paie pourtant le tarif externe. C'est la
   * comparaison à la génération active qui tranche.
   */
  async detailPour(
    evenement: Evenement,
    user?: User,
  ): Promise<EvenementAvecTarif> {
    const generation = await this.generationService.trouverActive();
    const tarifCampus =
      generation !== null &&
      user !== undefined &&
      beneficieDuTarifCampus(user.promotion, generation.annee);

    const illimite = evenement.capaciteMax === 0;
    const restantes = illimite
      ? null
      : Math.max(0, evenement.capaciteMax - evenement.inscriptionsActuelles);

    return {
      prixApplicable: this.prixApplicable(evenement, tarifCampus),
      tarifCampus,
      placesRestantes: restantes,
      complet: restantes !== null && restantes === 0,
    };
  }

  private prixApplicable(evenement: Evenement, tarifCampus: boolean): number {
    if (evenement.type === TypeEvenement.GRATUIT) {
      return 0;
    }
    return tarifCampus ? evenement.prixCampus : evenement.prixExterne;
  }

  // ────────────────────────────  Écriture  ──────────────────────────────

  async creer(
    dto: CreerEvenementDto,
    demandeur: Demandeur,
  ): Promise<Evenement> {
    const evenement = this.preparer(
      dto,
      await this.generationService.trouverActive(),
    );
    await this.verifierDroitSurLePasse([evenement], demandeur);
    return this.evenements.save(evenement);
  }

  /**
   * Enregistre tout un programme.
   *
   * Tout ou rien : la moitié d'une liste enregistrée obligerait à deviner
   * lesquels manquent, et la renvoyer créerait des doublons. Les refus sont
   * donc tous relevés d'abord, ligne par ligne, avant la moindre écriture.
   */
  async creerProgramme(
    dto: CreerProgrammeDto,
    demandeur: Demandeur,
  ): Promise<Evenement[]> {
    const publier = dto.publier ?? false;
    const generation = await this.generationService.trouverActive();
    const refus: string[] = [];

    const evenements = dto.evenements.flatMap((ligne, i) => {
      try {
        const evenement = this.preparer(ligne, generation);
        if (publier) {
          this.verifierPubliable(evenement);
        }
        return [evenement];
      } catch (erreur) {
        refus.push(
          `ligne ${i + 1} (« ${ligne.titre} ») : ${(erreur as Error).message}`,
        );
        return [];
      }
    });

    if (refus.length > 0) {
      throw new BadRequestException(
        `Rien n’a été enregistré — ${refus.join(' ')}`,
      );
    }

    await this.verifierDroitSurLePasse(evenements, demandeur);

    // `save` sur une liste écrit dans une seule transaction.
    const crees = await this.evenements.save(evenements);
    return publier
      ? this.publierLot(
          crees.map((e) => e.id),
          demandeur,
        )
      : crees;
  }

  private preparer(
    dto: CreerEvenementDto,
    generation: Evenement['generation'],
  ): Evenement {
    this.verifierDates(dto.dateDebut, dto.dateFin);
    const precision = dto.precisionDate ?? PrecisionDate.HEURE;
    const heureFixee = precision === PrecisionDate.HEURE;
    if (!heureFixee && dto.billetterieOuverte) {
      throw new BadRequestException(HEURE_REQUISE);
    }

    return this.evenements.create({
      ...dto,
      options: normaliserOptions(dto.options ?? []),
      ...calerDates(
        precision,
        new Date(dto.dateDebut),
        dto.dateFin ? new Date(dto.dateFin) : null,
      ),
      ...(heureFixee ? {} : { billetterieOuverte: false }),
      // Rattaché au mandat en cours : c'est ce qui permettra, une fois la
      // génération archivée, de retrouver les événements de chaque promotion.
      generation,
      statut: StatutEvenement.BROUILLON,
    });
  }

  async mettreAJour(
    id: string,
    dto: MettreAJourEvenementDto,
    demandeur: Demandeur,
  ): Promise<Evenement> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });

    const debut = dto.dateDebut ?? evenement.dateDebut.toISOString();
    // `null` retire la date de fin ; absent, elle ne change pas.
    const fin =
      dto.dateFin === undefined
        ? evenement.dateFin?.toISOString()
        : dto.dateFin;
    this.verifierDates(debut, fin);

    const precision = dto.precisionDate ?? evenement.precisionDate;
    if (
      precision !== PrecisionDate.HEURE &&
      (evenement.billetterieOuverte || evenement.inscriptionsActuelles > 0)
    ) {
      // Des gens s'inscrivent, ou se sont inscrits, sur la foi d'une heure.
      throw new BadRequestException(
        evenement.inscriptionsActuelles > 0
          ? 'Cet événement a déjà des inscrits : il lui faut une date et une heure.'
          : 'Fermez d’abord la billetterie : on ne s’inscrit pas sans date ni heure fixées.',
      );
    }

    if (
      dto.capaciteMax !== undefined &&
      dto.capaciteMax !== 0 &&
      dto.capaciteMax < evenement.inscriptionsActuelles
    ) {
      // Réduire la capacité sous le nombre d'inscrits invaliderait des billets
      // déjà vendus. Le bureau doit annuler des inscriptions d'abord.
      throw new BadRequestException(
        `Cet événement compte déjà ${evenement.inscriptionsActuelles} inscrit(s) : ` +
          'la capacité ne peut pas être réduite en dessous.',
      );
    }

    // Des options modifiées ne doivent pas contredire des choix déjà faits :
    // retirer « XL » alors que douze personnes l'ont pris les laisserait avec
    // une réponse qui n'existe plus.
    const options =
      dto.options !== undefined ? normaliserOptions(dto.options) : undefined;
    if (options) {
      const conflits = conflitsAvecLesChoix(
        options,
        await lireUtilisations(this.evenements.manager, id),
      );
      if (conflits.length > 0) {
        throw new ConflictException(
          `Ces options contredisent des choix déjà faits : ${conflits.join(' ')}`,
        );
      }
    }

    const dates = calerDates(
      precision,
      new Date(debut),
      fin ? new Date(fin) : null,
    );
    // Corriger le texte d'un événement passé reste ouvert à tous ; l'envoyer
    // dans le passé, ou l'y déplacer, non.
    if (dates.dateDebut.getTime() !== evenement.dateDebut.getTime()) {
      await this.verifierDroitSurLePasse([dates], demandeur);
    }

    await this.evenements.update(id, {
      ...dto,
      ...(options ? { options } : {}),
      ...dates,
    });

    await this.nettoyage.remplacer(
      evenement.imageCouverture,
      dto.imageCouverture,
    );

    return this.trouver(id, { role: Role.ADMIN });
  }

  /**
   * Publie l'événement et prévient les personnes concernées.
   *
   * La publication est le seul moment où une diffusion part : republier un
   * événement déjà publié ne renotifie personne, sans quoi une correction de
   * faute de frappe alerterait toute la promotion. Un événement passé, ajouté
   * après coup pour compléter le programme, ne prévient personne non plus.
   */
  async publier(id: string, demandeur: Demandeur): Promise<Evenement> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });

    if (evenement.statut === StatutEvenement.PUBLIE) {
      return evenement;
    }
    this.verifierPubliable(evenement);
    await this.verifierDroitSurLePasse([evenement], demandeur);

    await this.evenements.update(id, { statut: StatutEvenement.PUBLIE });

    if (this.aCommence(evenement)) {
      this.logger.log(`Événement passé ajouté : ${evenement.titre}`);
      return this.trouver(id, { role: Role.ADMIN });
    }

    await this.notificationService.diffuser({
      type: TypeNotification.EVENEMENT,
      titre: `Nouvel événement : ${evenement.titre}`,
      message:
        `${evenement.titre} — ${evenement.lieu}, ${this.quand(evenement)}.` +
        (evenement.billetterieOuverte
          ? ''
          : ' Notez la date : les inscriptions ouvriront plus tard.'),
      lien: `/evenements/${evenement.id}`,
    });

    this.logger.log(`Événement publié : ${evenement.titre}`);

    return this.trouver(id, { role: Role.ADMIN });
  }

  /**
   * Publie plusieurs brouillons, avec **une seule** notification.
   *
   * Publiés un à un, les vingt événements d'une année enverraient vingt emails
   * à chacun le même jour.
   */
  async publierLot(ids: string[], demandeur: Demandeur): Promise<Evenement[]> {
    const trouves = await this.evenements.find({
      where: { id: In(ids) },
      order: { dateDebut: 'ASC' },
    });
    if (trouves.length !== ids.length) {
      throw new NotFoundException('L’un de ces événements n’existe plus.');
    }

    const nouveaux = trouves.filter((e) => e.statut !== StatutEvenement.PUBLIE);
    for (const evenement of nouveaux) {
      try {
        this.verifierPubliable(evenement);
      } catch (erreur) {
        throw new BadRequestException(
          `Rien n’a été publié — « ${evenement.titre} » : ${(erreur as Error).message}`,
        );
      }
    }

    await this.verifierDroitSurLePasse(nouveaux, demandeur);

    if (nouveaux.length === 1) {
      await this.publier(nouveaux[0].id, demandeur);
    } else if (nouveaux.length > 1) {
      await this.evenements.update(
        { id: In(nouveaux.map((e) => e.id)) },
        { statut: StatutEvenement.PUBLIE },
      );
      await this.annoncerLeProgramme(
        nouveaux.filter((e) => !this.aCommence(e)),
      );
    }

    return this.evenements.find({
      where: { id: In(ids) },
      order: { dateDebut: 'ASC' },
    });
  }

  /** N'annonce que ce qui vient : on ne note pas une date passée. */
  private async annoncerLeProgramme(evenements: Evenement[]): Promise<void> {
    if (evenements.length === 0) {
      return;
    }
    const cites = evenements
      .slice(0, 3)
      .map((e) => `${e.titre} (${this.jour(e)})`)
      .join(', ');
    const reste = evenements.length - 3;
    const pluriel = reste > 1 ? 's' : '';

    await this.notificationService.diffuser({
      type: TypeNotification.EVENEMENT,
      titre: `Le programme est en ligne : ${evenements.length} événement${evenements.length > 1 ? 's' : ''}`,
      message:
        `À noter dans votre agenda : ${cites}` +
        (reste > 0 ? ` et ${reste} autre${pluriel}.` : '.'),
      lien: '/evenements',
    });
    this.logger.log(`Programme publié : ${evenements.length} événements`);
  }

  // ─────────────────  Billetterie, annulation, rétablissement  ─────────────

  async ouvrirBilletterie(id: string, prevenir: boolean): Promise<Evenement> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });
    if (evenement.billetterieOuverte) {
      return evenement;
    }
    if (evenement.precisionDate !== PrecisionDate.HEURE) {
      throw new BadRequestException(HEURE_REQUISE);
    }

    await this.evenements.update(id, { billetterieOuverte: true });

    // Un brouillon n'est pas visible : l'annoncer mènerait à une page absente.
    if (prevenir && evenement.statut === StatutEvenement.PUBLIE) {
      await this.notificationService.diffuser({
        type: TypeNotification.EVENEMENT,
        titre: `Inscriptions ouvertes : ${evenement.titre}`,
        message: `Vous pouvez maintenant vous inscrire à « ${evenement.titre} », le ${this.jour(evenement)}.`,
        lien: `/evenements/${evenement.id}`,
      });
    }

    return this.trouver(id, { role: Role.ADMIN });
  }

  async fermerBilletterie(id: string): Promise<Evenement> {
    await this.trouver(id, { role: Role.ADMIN });
    await this.evenements.update(id, { billetterieOuverte: false });
    return this.trouver(id, { role: Role.ADMIN });
  }

  /**
   * Annule un événement publié, sans le faire disparaître.
   *
   * Seuls les inscrits sont prévenus : les autres le verront sur la page. Les
   * inscriptions restent en base — ce sont elles qui diront au bureau qui
   * rembourser, ce qu'aucun automatisme ne décide à sa place.
   */
  async annuler(id: string, motif?: string): Promise<Evenement> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });

    if (evenement.statut === StatutEvenement.ANNULE) {
      return evenement;
    }
    if (evenement.statut !== StatutEvenement.PUBLIE) {
      throw new BadRequestException(
        'Seul un événement publié s’annule : supprimez ce brouillon, ou laissez cette archive.',
      );
    }
    if (this.fin(evenement) <= Date.now()) {
      throw new BadRequestException('Cet événement a déjà eu lieu.');
    }

    const raison = motif?.trim() || null;
    await this.evenements.update(id, {
      statut: StatutEvenement.ANNULE,
      motifAnnulation: raison,
    });
    await this.prevenirLesInscrits(
      evenement,
      `Événement annulé : ${evenement.titre}`,
      `« ${evenement.titre} », prévu ${this.quand(evenement)}, est annulé.` +
        (raison ? ` ${raison}` : ''),
    );
    this.logger.log(`Événement annulé : ${evenement.titre}`);

    return this.trouver(id, { role: Role.ADMIN });
  }

  async retablir(id: string): Promise<Evenement> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });

    if (evenement.statut !== StatutEvenement.ANNULE) {
      throw new BadRequestException('Cet événement n’est pas annulé.');
    }
    if (this.fin(evenement) <= Date.now()) {
      throw new BadRequestException(
        'La date de cet événement est passée : corrigez-la avant de le rétablir.',
      );
    }

    await this.evenements.update(id, {
      statut: StatutEvenement.PUBLIE,
      motifAnnulation: null,
    });
    await this.prevenirLesInscrits(
      evenement,
      `Événement maintenu : ${evenement.titre}`,
      `« ${evenement.titre} » aura bien lieu, ${this.quand(evenement)}. Votre inscription reste valable.`,
    );

    return this.trouver(id, { role: Role.ADMIN });
  }

  private async prevenirLesInscrits(
    evenement: Evenement,
    titre: string,
    message: string,
  ): Promise<void> {
    const inscriptions = await this.evenements.manager.find(Inscription, {
      where: {
        evenement: { id: evenement.id },
        statut: In([StatutInscription.CONFIRMEE, StatutInscription.EN_ATTENTE]),
      },
      relations: { user: true, payeur: true },
    });
    // Qui a offert un billet est concerné aussi : c'est lui qui a payé.
    const inscrits = new Map(
      inscriptions
        .flatMap((i) => (i.payeur ? [i.user, i.payeur] : [i.user]))
        .map((user) => [user.id, user]),
    );

    await this.notificationService.notifierPlusieurs([...inscrits.values()], {
      type: TypeNotification.EVENEMENT,
      titre,
      message,
      lien: `/evenements/${evenement.id}`,
    });
  }

  private verifierPubliable(evenement: Evenement): void {
    if (evenement.statut === StatutEvenement.ARCHIVE) {
      throw new BadRequestException(
        'Un événement archivé ne peut pas être republié.',
      );
    }
    if (evenement.statut === StatutEvenement.ANNULE) {
      throw new BadRequestException(
        'Cet événement est annulé : rétablissez-le plutôt.',
      );
    }
  }

  private async verifierDroitSurLePasse(
    evenements: Pick<Evenement, 'dateDebut'>[],
    demandeur: Demandeur,
  ): Promise<void> {
    if (
      evenements.some((e) => this.aCommence(e)) &&
      !(await this.bureau.autorise(demandeur, Privilege.ACTIONS_SENSIBLES))
    ) {
      throw new ForbiddenException(
        'Cette date est déjà passée. Ajouter un événement passé est réservé à la présidence, au secrétariat, à la trésorerie et à leurs adjoints.',
      );
    }
  }

  private aCommence(evenement: Pick<Evenement, 'dateDebut'>): boolean {
    return evenement.dateDebut.getTime() <= Date.now();
  }

  private fin(evenement: Evenement): number {
    return (evenement.dateFin ?? evenement.dateDebut).getTime();
  }

  private quand(evenement: Evenement): string {
    const article =
      evenement.precisionDate === PrecisionDate.MOIS ? 'en' : 'le';
    return `${article} ${this.jour(evenement)}`;
  }

  /** Le jour vu du campus : le serveur, lui, vit en temps universel. */
  private jour(evenement: Evenement): string {
    return direLaDate(evenement.dateDebut, evenement.precisionDate);
  }

  async archiver(id: string): Promise<Evenement> {
    await this.trouver(id, { role: Role.ADMIN });
    await this.evenements.update(id, { statut: StatutEvenement.ARCHIVE });
    return this.trouver(id, { role: Role.ADMIN });
  }

  /**
   * Supprime un événement.
   *
   * Refusé dès qu'une inscription existe : la suppression emporterait les
   * billets en cascade, y compris ceux déjà payés, sans trace. L'archivage est
   * la sortie prévue pour un événement qui a vécu.
   */
  async supprimer(id: string): Promise<void> {
    const evenement = await this.trouver(id, { role: Role.ADMIN });

    if (evenement.inscriptionsActuelles > 0) {
      throw new ForbiddenException(
        `Cet événement compte ${evenement.inscriptionsActuelles} inscription(s) : ` +
          'archivez-le plutôt que de le supprimer.',
      );
    }

    await this.evenements.delete(id);

    await this.nettoyage.retirer(evenement.imageCouverture);
  }

  // ──────────────────────  Réservé à la billetterie  ────────────────────

  /**
   * Réserve une place de façon atomique.
   *
   * Le compteur est incrémenté **dans la condition même** de la mise à jour :
   * `WHERE inscriptions_actuelles < capacite_max`. Lire puis écrire laisserait
   * deux inscriptions simultanées passer la vérification avant que l'une ait
   * écrit — c'est exactement ainsi qu'on vend deux fois la dernière place.
   *
   * Renvoie `false` si l'événement est complet.
   */
  async reserverUnePlace(id: string): Promise<boolean> {
    const resultat = await this.evenements
      .createQueryBuilder()
      .update(Evenement)
      .set({ inscriptionsActuelles: () => 'inscriptions_actuelles + 1' })
      .where(
        'id = :id AND (capacite_max = 0 OR inscriptions_actuelles < capacite_max)',
        { id },
      )
      .execute();

    return resultat.affected === 1;
  }

  /** Rend une place au compteur, sans jamais le faire passer sous zéro. */
  async libererUnePlace(id: string): Promise<void> {
    await this.evenements
      .createQueryBuilder()
      .update(Evenement)
      .set({ inscriptionsActuelles: () => 'inscriptions_actuelles - 1' })
      .where('id = :id AND inscriptions_actuelles > 0', { id })
      .execute();
  }

  /** Événements publiés à venir, pour les rappels et les tableaux de bord. */
  aVenir(): Promise<Evenement[]> {
    return this.evenements.find({
      where: {
        statut: StatutEvenement.PUBLIE,
        dateDebut: MoreThan(new Date()),
      },
      order: { dateDebut: 'ASC' },
    });
  }

  private verifierDates(debut: string | Date, fin?: string | Date): void {
    const d = new Date(debut);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('La date de début est invalide.');
    }
    if (fin) {
      const f = new Date(fin);
      if (Number.isNaN(f.getTime())) {
        throw new BadRequestException('La date de fin est invalide.');
      }
      if (f.getTime() <= d.getTime()) {
        throw new BadRequestException(
          'La date de fin doit être postérieure à la date de début.',
        );
      }
    }
  }
}
