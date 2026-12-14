import { Language } from 'src/common/constants/languages.constant';

import type { PushNotificationTranslation } from './translations';

type Change = 'canceled' | 'changed';

const copy: Record<
  Language,
  (club: string, title: string, date: string) => Record<Change, string>
> = {
  [Language.FR]: (club, title, date) => ({
    canceled: `${club} : « ${title} » du ${date} est annulée.`,
    changed: `${club} : « ${title} » a changé, regardez votre calendrier.`,
  }),
  [Language.EN]: (club, title, date) => ({
    canceled: `${club}: "${title}" on ${date} is called off.`,
    changed: `${club}: "${title}" changed, see your calendar.`,
  }),
  [Language.IT]: (club, title, date) => ({
    canceled: `${club}: «${title}» del ${date} è annullata.`,
    changed: `${club}: «${title}» è cambiata, guarda il tuo calendario.`,
  }),
  [Language.ES]: (club, title, date) => ({
    canceled: `${club}: «${title}» del ${date} queda cancelada.`,
    changed: `${club}: «${title}» ha cambiado, mira tu calendario.`,
  }),
  [Language.PT_BR]: (club, title, date) => ({
    canceled: `${club}: "${title}" de ${date} foi cancelada.`,
    changed: `${club}: "${title}" mudou, veja seu calendário.`,
  }),
  [Language.DE]: (club, title, date) => ({
    canceled: `${club}: „${title}“ am ${date} fällt aus.`,
    changed: `${club}: „${title}“ hat sich geändert, sieh in deinen Kalender.`,
  }),
  [Language.PL]: (club, title, date) => ({
    canceled: `${club}: „${title}” z dnia ${date} jest odwołany.`,
    changed: `${club}: „${title}” się zmienił, sprawdź swój kalendarz.`,
  }),
  [Language.NL]: (club, title, date) => ({
    canceled: `${club}: ‘${title}’ op ${date} gaat niet door.`,
    changed: `${club}: ‘${title}’ is gewijzigd, bekijk je agenda.`,
  }),
};

/** An athlete's notice that a club session they were sent changed. */
export function clubSessionNotification(
  language: Language,
  change: Change,
  { club, title, date }: { club: string; title: string; date: string },
): PushNotificationTranslation {
  const texts = (copy[language] ?? copy[Language.EN])(club, title, date);
  return { title: club, body: texts[change] };
}

/** One session by its quoted title, several by their count */
const skippedCopy: Record<
  Language,
  {
    one: (title: string, names: string) => string;
    several: (count: number, names: string) => string;
  }
> = {
  [Language.FR]: {
    one: (title, names) =>
      `« ${title} » n'a pas été envoyée à ${names} : il manque une zone ou une métrique qu'elle utilise.`,
    several: (count, names) =>
      `${count} séances n'ont pas été envoyées à ${names} : il manque une zone ou une métrique qu'elles utilisent.`,
  },
  [Language.EN]: {
    one: (title, names) =>
      `"${title}" was not sent to ${names}: they lack a zone or metric it uses.`,
    several: (count, names) =>
      `${count} sessions were not sent to ${names}: they lack a zone or metric they use.`,
  },
  [Language.IT]: {
    one: (title, names) =>
      `«${title}» non è stata inviata a ${names}: manca una zona o una metrica che usa.`,
    several: (count, names) =>
      `${count} sedute non sono state inviate a ${names}: manca una zona o una metrica che usano.`,
  },
  [Language.ES]: {
    one: (title, names) =>
      `«${title}» no se envió a ${names}: falta una zona o una métrica que usa.`,
    several: (count, names) =>
      `${count} sesiones no se enviaron a ${names}: falta una zona o una métrica que usan.`,
  },
  [Language.PT_BR]: {
    one: (title, names) =>
      `"${title}" não foi enviada para ${names}: falta uma zona ou métrica que ela usa.`,
    several: (count, names) =>
      `${count} sessões não foram enviadas para ${names}: falta uma zona ou métrica que elas usam.`,
  },
  [Language.DE]: {
    one: (title, names) =>
      `„${title}“ wurde nicht an ${names} gesendet: Es fehlt eine Zone oder ein Wert, den sie nutzt.`,
    several: (count, names) =>
      `${count} Einheiten wurden nicht an ${names} gesendet: Es fehlt eine Zone oder ein Wert, den sie nutzen.`,
  },
  [Language.PL]: {
    one: (title, names) =>
      `„${title}” nie trafił do: ${names}. Brakuje strefy lub wskaźnika, których używa.`,
    several: (count, names) =>
      `Treningi (${count}) nie trafiły do: ${names}. Brakuje strefy lub wskaźnika, których używają.`,
  },
  [Language.NL]: {
    one: (title, names) =>
      `‘${title}’ is niet naar ${names} gestuurd: er ontbreekt een zone of waarde die ze gebruikt.`,
    several: (count, names) =>
      `${count} trainingen zijn niet naar ${names} gestuurd: er ontbreekt een zone of waarde die ze gebruiken.`,
  },
};

const NAMED = 3;

/**
 * A coach's notice that club sessions left out members lacking a target:
 * the first names, then a count of the others.
 */
export function clubSessionSkippedNotification(
  language: Language,
  { club, titles, names }: { club: string; titles: string[]; names: string[] },
): PushNotificationTranslation {
  const rest = names.length - NAMED;
  const listed =
    names.slice(0, NAMED).join(', ') + (rest > 0 ? ` +${rest}` : '');
  const texts = skippedCopy[language] ?? skippedCopy[Language.EN];
  const body =
    titles.length === 1
      ? texts.one(titles[0], listed)
      : texts.several(titles.length, listed);
  return { title: club, body };
}
