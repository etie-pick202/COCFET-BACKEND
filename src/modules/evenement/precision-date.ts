/**
 * Jusqu'où la date d'un événement est connue.
 *
 * Le programme d'une année s'écrit avant les horaires, et parfois avant les
 * jours. Inventer « 08 h 00 » ferait venir des gens à une heure que personne
 * n'a décidée.
 */
export enum PrecisionDate {
  HEURE = 'HEURE',
  /** Le jour est fixé, l'heure non. */
  JOUR = 'JOUR',
  /** « En avril » : ni jour ni heure. */
  MOIS = 'MOIS',
}

/** Douala vit à UTC+1 toute l'année, sans heure d'été. */
const DECALAGE_MS = 60 * 60 * 1000;

/** Dernière minute du jour, ou du mois, vue du campus. */
function finDePeriode(date: Date, precision: PrecisionDate): Date {
  const local = new Date(date.getTime() + DECALAGE_MS);
  const annee = local.getUTCFullYear();
  const mois = local.getUTCMonth();
  const fin =
    precision === PrecisionDate.MOIS
      ? // Le jour 0 du mois suivant est le dernier de celui-ci.
        Date.UTC(annee, mois + 1, 0, 23, 59)
      : Date.UTC(annee, mois, local.getUTCDate(), 23, 59);
  return new Date(fin - DECALAGE_MS);
}

/**
 * Cale les dates sur ce que l'on sait vraiment.
 *
 * Sans heure, l'événement est rangé à la fin de sa période : il reste « à
 * venir » toute la journée, ou tout le mois, au lieu de passer pour terminé.
 */
export function calerDates(
  precision: PrecisionDate,
  debut: Date,
  fin: Date | null,
): { dateDebut: Date; dateFin: Date | null } {
  if (precision === PrecisionDate.HEURE) {
    return { dateDebut: debut, dateFin: fin };
  }
  const dateDebut = finDePeriode(debut, precision);
  const dateFin = fin ? finDePeriode(fin, precision) : null;
  return {
    dateDebut,
    // Même jour, ou même mois : il n'y a pas de période à afficher.
    dateFin:
      dateFin && dateFin.getTime() > dateDebut.getTime() ? dateFin : null,
  };
}

/** « 16/01/2027 », ou « avril 2027 » quand le jour n'est pas fixé. */
export function direLaDate(date: Date, precision: PrecisionDate): string {
  return date.toLocaleDateString('fr-FR', {
    timeZone: 'Africa/Douala',
    ...(precision === PrecisionDate.MOIS
      ? { month: 'long', year: 'numeric' }
      : {}),
  });
}
