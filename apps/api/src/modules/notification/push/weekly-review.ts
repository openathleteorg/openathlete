import { Language } from 'src/common/constants/languages.constant';

import type { PushNotificationTranslation } from './translations';

const titles: Record<Language, string> = {
  [Language.FR]: 'Votre bilan de la semaine est prêt',
  [Language.EN]: 'Your weekly review is ready',
  [Language.IT]: 'Il tuo bilancio della settimana è pronto',
  [Language.ES]: 'Tu balance de la semana está listo',
  [Language.PT_BR]: 'Seu resumo da semana está pronto',
  [Language.DE]: 'Dein Wochenrückblick ist fertig',
  [Language.PL]: 'Twoje podsumowanie tygodnia jest gotowe',
  [Language.NL]: 'Je weekoverzicht staat klaar',
};

/** The Sunday evening review: its headline is the body */
export function weeklyReviewNotification(
  language: Language,
  headline: string,
): PushNotificationTranslation {
  return { title: titles[language] ?? titles[Language.EN], body: headline };
}
