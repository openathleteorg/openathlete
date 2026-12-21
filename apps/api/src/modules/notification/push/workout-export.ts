import { Language } from 'src/common/constants/languages.constant';

import { formatDay } from '../emails/core/format';
import type { PushNotificationTranslation } from './translations';

type Copy = {
  title: string;
  body: (session: string | null, date: string, provider: string) => string;
};

const copy: Record<Language, Copy> = {
  [Language.FR]: {
    title: 'Séance envoyée sans certaines cibles',
    body: (session, date, provider) =>
      `${session ? `« ${session} »` : 'Votre séance'} du ${date} est sur ${provider} sans cible sur certaines étapes : leur zone a été supprimée. Choisissez une zone dans la séance pour la renvoyer.`,
  },
  [Language.EN]: {
    title: 'Session sent without some targets',
    body: (session, date, provider) =>
      `${session ? `"${session}"` : 'Your session'} on ${date} went to ${provider} with no target on some steps: their zone was deleted. Pick a zone in the session to send it again.`,
  },
  [Language.IT]: {
    title: 'Seduta inviata senza alcuni obiettivi',
    body: (session, date, provider) =>
      `${session ? `«${session}»` : 'La tua seduta'} del ${date} è su ${provider} senza obiettivo in alcuni passaggi: la loro zona è stata eliminata. Scegli una zona nella seduta per inviarla di nuovo.`,
  },
  [Language.ES]: {
    title: 'Sesión enviada sin algunos objetivos',
    body: (session, date, provider) =>
      `${session ? `«${session}»` : 'Tu sesión'} del ${date} está en ${provider} sin objetivo en algunos pasos: su zona se ha eliminado. Elige una zona en la sesión para enviarla de nuevo.`,
  },
  [Language.PT_BR]: {
    title: 'Treino enviado sem alguns alvos',
    body: (session, date, provider) =>
      `${session ? `"${session}"` : 'Seu treino'} de ${date} foi para o ${provider} sem alvo em algumas etapas: a zona delas foi excluída. Escolha uma zona no treino para enviá-lo de novo.`,
  },
  [Language.DE]: {
    title: 'Einheit ohne einige Ziele gesendet',
    body: (session, date, provider) =>
      `${session ? `„${session}“` : 'Deine Einheit'} am ${date} ist bei ${provider} bei einigen Schritten ohne Ziel: ihre Zone wurde gelöscht. Wähle in der Einheit eine Zone, um sie erneut zu senden.`,
  },
  [Language.PL]: {
    title: 'Trening wysłany bez niektórych celów',
    body: (session, date, provider) =>
      `${session ? `„${session}”` : 'Twój trening'} z dnia ${date} trafił do ${provider} bez celu w niektórych krokach: ich strefa została usunięta. Wybierz strefę w treningu, aby wysłać go ponownie.`,
  },
  [Language.NL]: {
    title: 'Training verzonden zonder enkele doelen',
    body: (session, date, provider) =>
      `${session ? `‘${session}’` : 'Je training'} op ${date} staat op ${provider} zonder doel bij enkele stappen: hun zone is verwijderd. Kies een zone in de training om hem opnieuw te versturen.`,
  },
};

/** An athlete's notice that a session reached their watch with steps left open. */
export function lostZoneTargetsNotification(
  language: Language,
  {
    session,
    date,
    provider,
  }: { session: string | null; date: string; provider: string },
): PushNotificationTranslation {
  const texts = copy[language] ?? copy[Language.EN];
  return {
    title: texts.title,
    body: texts.body(session, formatDay(language, new Date(date)), provider),
  };
}
