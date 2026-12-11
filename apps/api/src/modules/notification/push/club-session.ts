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

const skippedCopy: Record<Language, (title: string, names: string) => string> =
  {
    [Language.FR]: (title, names) =>
      `« ${title} » n'a pas été envoyée à ${names} : il manque une zone ou une métrique qu'elle utilise.`,
    [Language.EN]: (title, names) =>
      `"${title}" was not sent to ${names}: they lack a zone or metric it uses.`,
    [Language.IT]: (title, names) =>
      `«${title}» non è stata inviata a ${names}: manca una zona o una metrica che usa.`,
    [Language.ES]: (title, names) =>
      `«${title}» no se envió a ${names}: falta una zona o una métrica que usa.`,
    [Language.PT_BR]: (title, names) =>
      `"${title}" não foi enviada para ${names}: falta uma zona ou métrica que ela usa.`,
    [Language.DE]: (title, names) =>
      `„${title}“ wurde nicht an ${names} gesendet: Es fehlt eine Zone oder ein Wert, den sie nutzt.`,
    [Language.PL]: (title, names) =>
      `„${title}” nie trafił do: ${names}. Brakuje strefy lub wskaźnika, których używa.`,
    [Language.NL]: (title, names) =>
      `‘${title}’ is niet naar ${names} gestuurd: er ontbreekt een zone of waarde die ze gebruikt.`,
  };

const NAMED = 3;

/** A coach's notice that a club session left out members lacking a target */
export function clubSessionSkippedNotification(
  language: Language,
  { club, title, names }: { club: string; title: string; names: string[] },
): PushNotificationTranslation {
  const rest = names.length - NAMED;
  const listed =
    names.slice(0, NAMED).join(', ') + (rest > 0 ? ` +${rest}` : '');
  const body = (skippedCopy[language] ?? skippedCopy[Language.EN])(
    title,
    listed,
  );
  return { title: club, body };
}
