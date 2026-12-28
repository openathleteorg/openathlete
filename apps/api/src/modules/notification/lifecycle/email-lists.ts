import type { LifecycleEmailKind } from '@openathlete/database';
import type { EmailLanguage } from '@openathlete/shared';

import { EmailList } from './unsubscribe-token';

/** The setting that turns each email off; none for a reply to a purchase */
export const LIST_OF_KIND: Record<LifecycleEmailKind, EmailList | null> = {
  CONNECT_REMINDER: 'tips',
  CONNECT_QUESTION: 'tips',
  IMPORT_DONE: 'tips',
  PLAN_NUDGE: 'tips',
  CONNECTION_LOST: 'tips',
  // About a connection they made, which stops unless they act
  GARMIN_RECONNECT: null,
  MONTHLY_RECAP: 'recap',
  SUPPORTER_ASK: 'news',
  SUPPORTER_CANCELLED: null,
  // About the subscription they pay for
  FOUNDER_ANNOUNCEMENT: null,
  WEEKLY_RECAP: 'weekly',
  COACH_WEEKLY: 'coach_weekly',
  // A notice the terms of sale themselves promise to subscribers
  TERMS_UPDATED: null,
  // About a payment they made: its end, which the terms promise to announce
  SUPPORTER_ONCE_ENDING: null,
  SUPPORTER_ONCE_ENDED: null,
  // To those who asked for news; the recap's subscribers may get it too,
  // from their own list (the email then says which: NextEmail.list)
  SUPPORT_LETTER: 'news',
  // About the account's own rights: a trial that started, and its end
  COACH_TRIAL_STARTED: null,
  COACH_TRIAL_ENDING: null,
  COACH_TOOLS_PREVIEW_ENDED: null,
  // The notice the law asks for before a yearly renewal
  SUPPORTER_RENEWAL_NOTICE: null,
  // Getting started as a coach: tips, as the watch reminders are
  COACH_START: 'tips',
  COACH_INVITE: 'tips',
  COACH_QUESTION: 'tips',
  // About the subscription they pay for
  PAYMENT_FAILED: null,
  STORE_STILL_RENEWS: null,
  // Commercial: only to those who asked for news
  CHECKOUT_RECOVERY: 'news',
  // The athlete's own figures, as the recap is: one setting for both
  RECORD: 'recap',
};

/** Why the person gets the emails of a list, at their foot */
export const LIST_REASONS: Record<EmailList, Record<EmailLanguage, string>> = {
  tips: {
    FR: 'Vous recevez ces conseils parce que vous avez un compte OpenAthlete.',
    EN: 'You get these tips because you have an OpenAthlete account.',
    IT: 'Ricevi questi consigli perché hai un account OpenAthlete.',
    ES: 'Recibes estos consejos porque tienes una cuenta de OpenAthlete.',
    PT_BR: 'Você recebe estas dicas porque tem uma conta no OpenAthlete.',
    DE: 'Du erhältst diese Tipps, weil du ein OpenAthlete-Konto hast.',
    PL: 'Dostajesz te wskazówki, bo masz konto w OpenAthlete.',
    NL: 'Je ontvangt deze tips omdat je een OpenAthlete-account hebt.',
  },
  recap: {
    FR: 'Vous recevez ce récapitulatif chaque mois où vous vous entraînez.',
    EN: 'You get this recap each month you train.',
    IT: 'Ricevi questo riepilogo ogni mese in cui ti alleni.',
    ES: 'Recibes este resumen cada mes que entrenas.',
    PT_BR: 'Você recebe este resumo todo mês em que treina.',
    DE: 'Du erhältst diesen Rückblick in jedem Monat, in dem du trainierst.',
    PL: 'Dostajesz to podsumowanie w każdym miesiącu, w którym trenujesz.',
    NL: 'Je ontvangt dit overzicht elke maand waarin je traint.',
  },
  news: {
    FR: 'Vous recevez ce message parce que vous avez demandé des nouvelles du projet.',
    EN: 'You get this because you asked for news about the project.',
    IT: 'Ricevi questo messaggio perché hai chiesto notizie sul progetto.',
    ES: 'Recibes este mensaje porque pediste noticias del proyecto.',
    PT_BR: 'Você recebe esta mensagem porque pediu notícias do projeto.',
    DE: 'Du erhältst diese Nachricht, weil du Neuigkeiten zum Projekt angefordert hast.',
    PL: 'Dostajesz tę wiadomość, bo chcesz otrzymywać wieści o projekcie.',
    NL: 'Je ontvangt dit bericht omdat je om nieuws over het project hebt gevraagd.',
  },
  questionnaires: {
    FR: 'Vous recevez cet email parce que votre coach vous a envoyé un questionnaire.',
    EN: 'You get this email because your coach sent you a questionnaire.',
    IT: 'Ricevi questa email perché il tuo coach ti ha inviato un questionario.',
    ES: 'Recibes este correo porque tu entrenador te ha enviado un cuestionario.',
    PT_BR:
      'Você recebe este e-mail porque seu treinador enviou um questionário.',
    DE: 'Du erhältst diese E-Mail, weil dir dein Coach einen Fragebogen geschickt hat.',
    PL: 'Dostajesz tę wiadomość, bo Twój trener wysłał Ci ankietę.',
    NL: 'Je ontvangt deze e-mail omdat je coach je een vragenlijst heeft gestuurd.',
  },
  weekly: {
    FR: 'Tu reçois ce récap le lundi, tant que tu t’entraînes ou que tu planifies.',
    EN: 'You get this recap on Mondays, as long as you train or plan.',
    IT: 'Ricevi questo riepilogo il lunedì, finché ti alleni o pianifichi.',
    ES: 'Recibes este resumen los lunes, mientras entrenes o planifiques.',
    PT_BR: 'Você recebe este resumo às segundas, enquanto treinar ou planejar.',
    DE: 'Du erhältst diesen Rückblick montags, solange du trainierst oder planst.',
    PL: 'Dostajesz to podsumowanie w poniedziałki, dopóki trenujesz lub planujesz.',
    NL: 'Je ontvangt dit overzicht op maandag, zolang je traint of plant.',
  },
  coach_weekly: {
    FR: 'Tu reçois ce point le lundi parce que tu coaches des athlètes sur OpenAthlete.',
    EN: 'You get this on Mondays because you coach athletes on OpenAthlete.',
    IT: 'Ricevi questo punto il lunedì perché alleni atleti su OpenAthlete.',
    ES: 'Recibes este resumen los lunes porque entrenas a atletas en OpenAthlete.',
    PT_BR:
      'Você recebe este resumo às segundas porque treina atletas no OpenAthlete.',
    DE: 'Du erhältst diese Übersicht montags, weil du Athleten auf OpenAthlete betreust.',
    PL: 'Dostajesz to podsumowanie w poniedziałki, bo trenujesz zawodników w OpenAthlete.',
    NL: 'Je ontvangt dit overzicht op maandag omdat je atleten coacht op OpenAthlete.',
  },
  invitation: {
    FR: 'Vous recevez ce rappel parce qu’un coach vous a invité sur OpenAthlete.',
    EN: 'You get this reminder because a coach invited you to OpenAthlete.',
    IT: 'Ricevi questo promemoria perché un coach ti ha invitato su OpenAthlete.',
    ES: 'Recibes este recordatorio porque un entrenador te ha invitado a OpenAthlete.',
    PT_BR:
      'Você recebe este lembrete porque um treinador convidou você para o OpenAthlete.',
    DE: 'Du erhältst diese Erinnerung, weil dich ein Coach zu OpenAthlete eingeladen hat.',
    PL: 'Dostajesz to przypomnienie, bo trener zaprosił Cię do OpenAthlete.',
    NL: 'Je ontvangt deze herinnering omdat een coach je heeft uitgenodigd voor OpenAthlete.',
  },
};

/** The website speaks the same languages, under these path prefixes */
export const WEBSITE_LOCALES: Record<EmailLanguage, string> = {
  FR: 'fr',
  EN: 'en',
  IT: 'it',
  ES: 'es',
  PT_BR: 'pt-br',
  DE: 'de',
  PL: 'pl',
  NL: 'nl',
};
