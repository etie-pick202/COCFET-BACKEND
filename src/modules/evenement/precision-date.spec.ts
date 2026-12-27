import { calerDates, direLaDate, PrecisionDate } from './precision-date';

const d = (iso: string) => new Date(iso);

describe('précision des dates', () => {
  it('garde l’heure quand elle est connue', () => {
    const debut = d('2027-02-20T09:00:00Z');
    const fin = d('2027-02-20T17:00:00Z');
    expect(calerDates(PrecisionDate.HEURE, debut, fin)).toEqual({
      dateDebut: debut,
      dateFin: fin,
    });
  });

  it('range un jour sans heure à sa dernière minute, vue de Douala', () => {
    // 23 h 30 en temps universel : déjà le 20 à Douala.
    expect(
      calerDates(PrecisionDate.JOUR, d('2027-02-19T23:30:00Z'), null),
    ).toEqual({ dateDebut: d('2027-02-20T22:59:00Z'), dateFin: null });
  });

  it('garde une période de plusieurs jours, pas une fin le même jour', () => {
    const debut = d('2027-03-08T08:00:00Z');
    expect(
      calerDates(PrecisionDate.JOUR, debut, d('2027-03-13T08:00:00Z')).dateFin,
    ).toEqual(d('2027-03-13T22:59:00Z'));
    expect(
      calerDates(PrecisionDate.JOUR, debut, d('2027-03-08T18:00:00Z')).dateFin,
    ).toBeNull();
  });

  it('range un mois à son dernier jour, décembre compris', () => {
    expect(
      calerDates(
        PrecisionDate.MOIS,
        d('2027-06-10T00:00:00Z'),
        d('2027-07-01T00:00:00Z'),
      ),
    ).toEqual({
      dateDebut: d('2027-06-30T22:59:00Z'),
      dateFin: d('2027-07-31T22:59:00Z'),
    });
    expect(
      calerDates(PrecisionDate.MOIS, d('2026-12-05T00:00:00Z'), null).dateDebut,
    ).toEqual(d('2026-12-31T22:59:00Z'));
  });

  it('ne dit que ce qui est décidé', () => {
    const date = d('2027-04-30T22:59:00Z');
    expect(direLaDate(date, PrecisionDate.JOUR)).toBe('30/04/2027');
    expect(direLaDate(date, PrecisionDate.MOIS)).toBe('avril 2027');
  });
});
