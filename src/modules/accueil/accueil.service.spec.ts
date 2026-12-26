import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { NettoyageFichiers } from '../file/nettoyage-fichiers.service';
import { AccueilService } from './accueil.service';
import { MEDIAS_MAX } from './dto/media-accueil.dto';
import {
  MediaAccueil,
  TypeMediaAccueil,
} from './entities/media-accueil.entity';

const media = (id: string, plus: Partial<MediaAccueil> = {}): MediaAccueil =>
  ({
    id,
    type: TypeMediaAccueil.IMAGE,
    cle: `accueil/${id}.png`,
    legende: null,
    ordre: 0,
    visible: true,
    ...plus,
  }) as MediaAccueil;

function creer(existants: MediaAccueil[] = []) {
  const depot = {
    find: jest.fn().mockResolvedValue(existants),
    findOneBy: jest.fn(({ id }: { id: string }) =>
      Promise.resolve(existants.find((m) => m.id === id) ?? null),
    ),
    create: jest.fn((m: Partial<MediaAccueil>) => m),
    save: jest.fn((m: unknown) => Promise.resolve(m)),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const nettoyage = {
    retirerDuDossier: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AccueilService(
    depot as unknown as Repository<MediaAccueil>,
    nettoyage as unknown as NettoyageFichiers,
  );
  return { service, depot, nettoyage };
}

describe('AccueilService', () => {
  it('ne montre au public que les médias visibles', async () => {
    const { service, depot } = creer();
    await service.visibles();
    expect(depot.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { visible: true } }),
    );
  });

  describe('ajouter', () => {
    it('place le nouveau média à la fin', async () => {
      const { service } = creer([media('a'), media('b', { ordre: 4 })]);
      await expect(
        service.ajouter({
          type: TypeMediaAccueil.VIDEO,
          cle: 'videos/gala.mp4',
          legende: '  Gala  ',
        }),
      ).resolves.toMatchObject({ ordre: 5, legende: 'Gala' });
    });

    it('commence à zéro et accepte l’absence de légende', async () => {
      const { service } = creer();
      await expect(
        service.ajouter({
          type: TypeMediaAccueil.IMAGE,
          cle: 'accueil/a.png',
        }),
      ).resolves.toMatchObject({ ordre: 0, legende: null });
    });

    it.each([
      [TypeMediaAccueil.IMAGE, 'cv/secret.pdf'],
      [TypeMediaAccueil.IMAGE, 'videos/gala.mp4'],
      [TypeMediaAccueil.VIDEO, 'accueil/a.png'],
      [TypeMediaAccueil.IMAGE, ''],
    ])('refuse un %s désignant « %s »', async (type, cle) => {
      const { service, depot } = creer();
      await expect(service.ajouter({ type, cle })).rejects.toThrow(
        BadRequestException,
      );
      expect(depot.save).not.toHaveBeenCalled();
    });

    it('refuse au-delà du plafond', async () => {
      const { service } = creer(
        Array.from({ length: MEDIAS_MAX }, (_, i) => media(`${i}`)),
      );
      await expect(
        service.ajouter({ type: TypeMediaAccueil.IMAGE, cle: 'accueil/z.png' }),
      ).rejects.toThrow(/déjà 12/);
    });
  });

  describe('modifier', () => {
    it('ne touche qu’aux champs transmis', async () => {
      const { service } = creer([media('a', { legende: 'Gala' })]);
      await expect(
        service.modifier('a', { visible: false }),
      ).resolves.toMatchObject({ visible: false, legende: 'Gala' });
    });

    it('retire la légende quand elle est vide', async () => {
      const { service } = creer([media('a', { legende: 'Gala' })]);
      await expect(
        service.modifier('a', { legende: ' ' }),
      ).resolves.toMatchObject({ legende: null, visible: true });
    });

    it('signale un média disparu', async () => {
      const { service } = creer();
      await expect(service.modifier('x', {})).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('ordonner', () => {
    it('attribue les rangs dans l’ordre donné', async () => {
      const { service } = creer([media('a'), media('b', { ordre: 1 })]);
      const range = await service.ordonner(['b', 'a']);
      expect(range.map((m) => [m.id, m.ordre])).toEqual([
        ['b', 0],
        ['a', 1],
      ]);
    });

    it.each([[['a']], [['a', 'x']]])(
      'refuse une liste incomplète ou inconnue : %j',
      async (ids) => {
        const { service } = creer([media('a'), media('b')]);
        await expect(service.ordonner(ids)).rejects.toThrow(/rechargez/);
      },
    );
  });

  it('supprime la ligne puis le fichier', async () => {
    const { service, depot, nettoyage } = creer([
      media('v', { type: TypeMediaAccueil.VIDEO, cle: 'videos/v.mp4' }),
    ]);
    await service.supprimer('v');
    expect(depot.delete).toHaveBeenCalledWith('v');
    expect(nettoyage.retirerDuDossier).toHaveBeenCalledWith(
      'videos',
      'videos/v.mp4',
    );
  });
});
