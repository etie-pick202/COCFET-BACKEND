import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NettoyageFichiers } from '../file/nettoyage-fichiers.service';
import { exigerFichierDuDossier } from '../file/propriete-fichier';
import {
  AjouterMediaAccueilDto,
  MEDIAS_MAX,
  ModifierMediaAccueilDto,
} from './dto/media-accueil.dto';
import {
  MediaAccueil,
  TypeMediaAccueil,
} from './entities/media-accueil.entity';

/** Où l'envoi range chaque type de média. */
const DOSSIERS: Record<TypeMediaAccueil, string> = {
  [TypeMediaAccueil.IMAGE]: 'accueil',
  [TypeMediaAccueil.VIDEO]: 'videos',
};

@Injectable()
export class AccueilService {
  constructor(
    @InjectRepository(MediaAccueil)
    private readonly medias: Repository<MediaAccueil>,
    private readonly nettoyage: NettoyageFichiers,
  ) {}

  /** Ce que voit un visiteur : les médias visibles, dans l'ordre. */
  visibles(): Promise<MediaAccueil[]> {
    return this.medias.find({
      where: { visible: true },
      order: { ordre: 'ASC', createdAt: 'ASC' },
    });
  }

  tous(): Promise<MediaAccueil[]> {
    return this.medias.find({ order: { ordre: 'ASC', createdAt: 'ASC' } });
  }

  async ajouter(dto: AjouterMediaAccueilDto): Promise<MediaAccueil> {
    if (!dto.cle) {
      throw new BadRequestException('Aucun fichier indiqué.');
    }
    exigerFichierDuDossier(DOSSIERS[dto.type], dto.cle);

    const existants = await this.tous();
    if (existants.length >= MEDIAS_MAX) {
      throw new BadRequestException(
        `Le carrousel compte déjà ${MEDIAS_MAX} médias : retirez-en un d’abord.`,
      );
    }

    return this.medias.save(
      this.medias.create({
        type: dto.type,
        cle: dto.cle,
        legende: dto.legende?.trim() || null,
        ordre: (existants.at(-1)?.ordre ?? -1) + 1,
      }),
    );
  }

  async modifier(
    id: string,
    dto: ModifierMediaAccueilDto,
  ): Promise<MediaAccueil> {
    const media = await this.trouver(id);
    if (dto.legende !== undefined) {
      media.legende = dto.legende.trim() || null;
    }
    if (dto.visible !== undefined) {
      media.visible = dto.visible;
    }
    return this.medias.save(media);
  }

  /**
   * Range le carrousel dans l'ordre donné.
   *
   * La liste doit être complète : un média oublié garderait son ancien rang et
   * s'intercalerait au hasard. Le cas se produit quand deux personnes du
   * bureau modifient le carrousel en même temps.
   */
  async ordonner(ids: string[]): Promise<MediaAccueil[]> {
    const parId = new Map((await this.tous()).map((m) => [m.id, m]));
    if (ids.length !== parId.size || ids.some((id) => !parId.has(id))) {
      throw new BadRequestException(
        'Le carrousel a changé entre-temps : rechargez la page.',
      );
    }

    return this.medias.save(
      ids.map((id, ordre) => Object.assign(parId.get(id)!, { ordre })),
    );
  }

  async supprimer(id: string): Promise<void> {
    const media = await this.trouver(id);
    await this.medias.delete(id);
    // La base d'abord, le stockage ensuite (cf. NettoyageFichiers).
    await this.nettoyage.retirerDuDossier(DOSSIERS[media.type], media.cle);
  }

  private async trouver(id: string): Promise<MediaAccueil> {
    const media = await this.medias.findOneBy({ id });
    if (!media) {
      throw new NotFoundException('Ce média n’existe plus.');
    }
    return media;
  }
}
