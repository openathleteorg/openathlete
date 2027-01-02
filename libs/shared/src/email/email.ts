import { z } from 'zod';

import type { AcquisitionSource } from '../types/dtos/auth/complete-onboarding.dto';
import type {
  CoachCurrentTool,
  CoachTeamSize,
} from '../types/dtos/auth/training-profile.dto';
import type { CoachSearchRequestDto } from '../types/dtos/core/coach-search.dto';
import type { OrganisationQuoteRequestDto } from '../types/dtos/core/organisation-quote.dto';
import type { MigrationHelpRequestDto } from '../types/dtos/migration/migration-help.dto';

/** An athlete invites someone without an account to coach them */
export type CoachInvitationNewProps = {
  athleteName: string;
  url: string;
  /** Null without billing: then everything is free and no price is named */
  pricing?: { freeAthletes: number; monthFromCents: number } | null;
  /** The team helps coaches move (MIGRATION_HELP_NOTIFY_EMAIL set) */
  migrationHelp?: boolean;
  /** The hosted instance, the only one that links to our website */
  hosted?: boolean;
};

/** An athlete invites a coach who already has an account */
export type CoachInvitationExistingProps = {
  athleteName: string;
  url: string;
  /** Athletes a coach follows for free; null without billing */
  freeAthletes?: number | null;
};

/**
 * An athlete answered their coach, who has no room left: what the coach
 * needs to let them in
 */
export type AthleteWaitingProps = {
  athleteName: string;
  /** The coach plans, in the app */
  url: string;
  /** On the free limit: what Coach gives and costs. Null on a paid plan */
  coach: {
    freeAthletes: number;
    coachAthletes: number;
    monthCents: number;
    yearCents: number;
    /** Days without a charge a first Coach plan starts with; null once used */
    freeDays: number | null;
  } | null;
};

/** A user's saved language, which their emails are written in. */
export const emailLanguageSchema = z.enum([
  'FR',
  'EN',
  'IT',
  'ES',
  'PT_BR',
  'DE',
  'PL',
  'NL',
]);

export type EmailLanguage = z.infer<typeof emailLanguageSchema>;

const emailSubjects: {
  'password-reset': Record<EmailLanguage, string>;
  welcome: Record<EmailLanguage, string>;
  'subscription-confirmation': Record<EmailLanguage, string>;
  'athlete-invitation': Record<EmailLanguage, string>;
  'athlete-invitation-existing': Record<EmailLanguage, string>;
  'coach-invitation-new': Record<EmailLanguage, string>;
  'coach-invitation-existing': Record<EmailLanguage, string>;
  'athlete-waiting': Record<EmailLanguage, string>;
  'athlete-joined': Record<EmailLanguage, string>;
  'connect-nudge': Record<EmailLanguage, string>;
  'ai-access-request': Record<EmailLanguage, string>;
  'signup-notification': Record<EmailLanguage, string>;
  'club-invitation': Record<EmailLanguage, string>;
  'coach-search-request': Record<EmailLanguage, string>;
  'migration-help-request': Record<EmailLanguage, string>;
  'coach-signup-notification': Record<EmailLanguage, string>;
  'migration-review': Record<EmailLanguage, string>;
  'migration-review-team': Record<EmailLanguage, string>;
  'organisation-quote-request': Record<EmailLanguage, string>;
} = {
  'organisation-quote-request': {
    ES: 'Una estructura pide su presupuesto Organización',
    FR: 'Une structure demande son devis Organisation',
    EN: 'A structure asks for its Organisation quote',
    IT: 'Una struttura chiede il preventivo Organizzazione',
    PT_BR: 'Uma estrutura pede o orçamento Organização',
    DE: 'Eine Struktur bittet um ihr Organisation-Angebot',
    PL: 'Struktura prosi o wycenę planu Organizacja',
    NL: 'Een structuur vraagt haar Organisatie-offerte aan',
  },
  'migration-review': {
    ES: 'Tu importación en OpenAthlete',
    FR: 'Votre import dans OpenAthlete',
    EN: 'Your import into OpenAthlete',
    IT: 'La tua importazione in OpenAthlete',
    PT_BR: 'Sua importação no OpenAthlete',
    DE: 'Dein Import in OpenAthlete',
    PL: 'Twój import do OpenAthlete',
    NL: 'Je import in OpenAthlete',
  },
  'migration-review-team': {
    ES: 'Una importación espera al equipo',
    FR: 'Un import attend l’équipe',
    EN: 'An import is waiting for the team',
    IT: 'Un’importazione attende il team',
    PT_BR: 'Uma importação aguarda a equipe',
    DE: 'Ein Import wartet auf das Team',
    PL: 'Import czeka na zespół',
    NL: 'Een import wacht op het team',
  },
  'coach-signup-notification': {
    ES: 'Un entrenador con equipo se ha registrado',
    FR: 'Un coach avec un effectif vient de s’inscrire',
    EN: 'A coach with a team just signed up',
    IT: 'Un coach con una squadra si è appena iscritto',
    PT_BR: 'Um treinador com equipe acabou de se cadastrar',
    DE: 'Ein Coach mit Team hat sich gerade registriert',
    PL: 'Trener z zespołem właśnie się zarejestrował',
    NL: 'Een coach met een team heeft zich net aangemeld',
  },
  'migration-help-request': {
    ES: 'Un entrenador quiere ayuda para traer a su equipo',
    FR: 'Un coach veut de l’aide pour migrer son effectif',
    EN: 'A coach wants help moving their team over',
    IT: 'Un coach vuole aiuto per trasferire la sua squadra',
    PT_BR: 'Um treinador quer ajuda para migrar sua equipe',
    DE: 'Ein Coach möchte Hilfe beim Umzug seines Teams',
    PL: 'Trener prosi o pomoc w przeniesieniu zespołu',
    NL: 'Een coach wil hulp bij het overzetten van zijn team',
  },
  'coach-search-request': {
    ES: 'Un atleta busca entrenador',
    FR: 'Un athlète cherche un coach',
    EN: 'An athlete is looking for a coach',
    IT: 'Un atleta cerca un coach',
    PT_BR: 'Um atleta procura um treinador',
    DE: 'Ein Athlet sucht einen Coach',
    PL: 'Sportowiec szuka trenera',
    NL: 'Een atleet zoekt een coach',
  },
  'club-invitation': {
    ES: 'Únete a tu club en OpenAthlete',
    FR: 'Rejoignez votre club sur OpenAthlete',
    EN: 'Join your club on OpenAthlete',
    IT: 'Entra nel tuo club su OpenAthlete',
    PT_BR: 'Entre no seu clube no OpenAthlete',
    DE: 'Tritt deinem Verein auf OpenAthlete bei',
    PL: 'Dołącz do swojego klubu w OpenAthlete',
    NL: 'Word lid van je club op OpenAthlete',
  },
  'password-reset': {
    ES: 'Restablece tu contraseña',
    FR: 'Réinitialisation de votre mot de passe',
    EN: 'Reset your password',
    IT: 'Reimposta la tua password',
    PT_BR: 'Redefina sua senha',
    DE: 'Setze dein Passwort zurück',
    PL: 'Zresetuj swoje hasło',
    NL: 'Stel je wachtwoord opnieuw in',
  },
  welcome: {
    ES: 'Tu cuenta de OpenAthlete',
    FR: 'Votre compte OpenAthlete',
    EN: 'Your OpenAthlete account',
    IT: 'Il tuo account OpenAthlete',
    PT_BR: 'Sua conta OpenAthlete',
    DE: 'Dein OpenAthlete-Konto',
    PL: 'Twoje konto OpenAthlete',
    NL: 'Je OpenAthlete-account',
  },
  'subscription-confirmation': {
    ES: 'Gracias por apoyar OpenAthlete',
    FR: 'Merci de soutenir OpenAthlete',
    EN: 'Thank you for supporting OpenAthlete',
    IT: 'Grazie per sostenere OpenAthlete',
    PT_BR: 'Agradecemos por apoiar o OpenAthlete',
    DE: 'Danke, dass du OpenAthlete unterstützt',
    PL: 'Dziękujemy, że wspierasz OpenAthlete',
    NL: 'Bedankt dat je OpenAthlete steunt',
  },
  'athlete-invitation': {
    ES: 'Invitación para unirte a OpenAthlete',
    FR: 'Invitation à rejoindre OpenAthlete',
    EN: 'Invitation to join OpenAthlete',
    IT: 'Invito a unirsi a OpenAthlete',
    PT_BR: 'Convite para entrar no OpenAthlete',
    DE: 'Einladung zu OpenAthlete',
    PL: 'Zaproszenie do OpenAthlete',
    NL: 'Uitnodiging voor OpenAthlete',
  },
  'athlete-invitation-existing': {
    ES: 'Nueva invitación de entrenador',
    FR: 'Nouvelle invitation de coach',
    EN: 'New coach invitation',
    IT: 'Nuovo invito da coach',
    PT_BR: 'Novo convite de treinador',
    DE: 'Neue Einladung von einem Coach',
    PL: 'Nowe zaproszenie od trenera',
    NL: 'Nieuwe uitnodiging van een coach',
  },
  'coach-invitation-new': {
    ES: 'Invitación para unirte a OpenAthlete',
    FR: 'Invitation à rejoindre OpenAthlete',
    EN: 'Invitation to join OpenAthlete',
    IT: 'Invito a unirsi a OpenAthlete',
    PT_BR: 'Convite para entrar no OpenAthlete',
    DE: 'Einladung zu OpenAthlete',
    PL: 'Zaproszenie do OpenAthlete',
    NL: 'Uitnodiging voor OpenAthlete',
  },
  'coach-invitation-existing': {
    ES: 'Nueva invitación de entrenador',
    FR: 'Nouvelle invitation de coach',
    EN: 'New coach invitation',
    IT: 'Nuovo invito da coach',
    PT_BR: 'Novo convite de treinador',
    DE: 'Neue Einladung von einem Coach',
    PL: 'Nowe zaproszenie od trenera',
    NL: 'Nieuwe uitnodiging van een coach',
  },
  'connect-nudge': {
    ES: 'Tu entrenador espera tus sesiones',
    FR: 'Votre coach attend vos séances',
    EN: 'Your coach is waiting for your sessions',
    IT: 'Il tuo coach aspetta le tue sessioni',
    PT_BR: 'Seu treinador está esperando seus treinos',
    DE: 'Dein Coach wartet auf deine Einheiten',
    PL: 'Twój trener czeka na Twoje treningi',
    NL: 'Je coach wacht op je trainingen',
  },
  'ai-access-request': {
    ES: 'Tu entrenador te pide acceso para su asistente de IA',
    FR: 'Votre coach demande un accès pour son assistant IA',
    EN: 'Your coach asks for access for their AI assistant',
    IT: 'Il tuo coach chiede un accesso per il suo assistente IA',
    PT_BR: 'Seu treinador pede acesso para o assistente de IA dele',
    DE: 'Dein Coach bittet um Zugriff für seinen KI-Assistenten',
    PL: 'Twój trener prosi o dostęp dla swojego asystenta AI',
    NL: 'Je coach vraagt toegang voor zijn AI-assistent',
  },
  'athlete-waiting': {
    ES: 'Un atleta espera para unirse a ti',
    FR: 'Un athlète attend de vous rejoindre',
    EN: 'An athlete is waiting to join you',
    IT: 'Un atleta aspetta di unirsi a te',
    PT_BR: 'Um atleta está esperando para se juntar a você',
    DE: 'Ein Athlet wartet darauf, zu dir zu kommen',
    PL: 'Zawodnik czeka, aby do Ciebie dołączyć',
    NL: 'Een atleet wacht om zich bij je aan te sluiten',
  },
  'athlete-joined': {
    ES: 'Un atleta se ha unido a ti',
    FR: 'Un athlète vous a rejoint',
    EN: 'An athlete has joined you',
    IT: 'Hai un nuovo atleta',
    PT_BR: 'Um atleta se juntou a você',
    DE: 'Ein Athlet hat sich dir angeschlossen',
    PL: 'Zawodnik do Ciebie dołączył',
    NL: 'Een atleet heeft zich bij je aangesloten',
  },
  'signup-notification': {
    ES: 'Nuevo registro de usuario',
    FR: 'Nouvelle inscription utilisateur',
    EN: 'New user signup',
    IT: 'Nuova registrazione utente',
    PT_BR: 'Novo cadastro de usuário',
    DE: 'Neue Registrierung',
    PL: 'Nowa rejestracja użytkownika',
    NL: 'Nieuwe gebruiker aangemeld',
  },
} as const;

export const emailLibrary = {
  'password-reset': {
    defaultSubject: emailSubjects['password-reset'],
    props: {} as { url: string },
  },
  welcome: {
    defaultSubject: emailSubjects.welcome,
    props: {} as {
      name?: string;
      connections_url: string;
      /** For a coach who does not train: where they invite their athletes */
      invite_url?: string;
      /** Who signs, on instances that write to their users in person */
      signature?: string;
    },
  },
  'subscription-confirmation': {
    defaultSubject: emailSubjects['subscription-confirmation'],
    props: {} as {
      name?: string;
      subscription_settings_url: string;
      /** Price of the Supporter tier, in euro cents */
      amount_cents?: number;
      interval?: 'month' | 'year' | 'once';
      /** A one-time payment: the day its months end, as an ISO date */
      ends_at?: string;
      /** What was bought: Supporter when absent */
      offer?: 'SUPPORTER' | 'COACH' | 'COACH_PRO' | 'CLUB' | 'ORGANISATION';
      /** ISO currency of amount_cents, lowercase; euros when absent */
      currency?: string;
      /** A plan that starts with days without a charge: the first one, ISO */
      first_charge_at?: string;
      /** Athletes the Coach plan covers, or the Club plan, or the tier */
      athlete_limit?: number;
      /** The club a Club plan was paid for */
      club_name?: string;
    },
  },
  'athlete-invitation': {
    defaultSubject: emailSubjects['athlete-invitation'],
    props: {} as { coachName: string; url: string },
  },
  'athlete-invitation-existing': {
    defaultSubject: emailSubjects['athlete-invitation-existing'],
    props: {} as { coachName: string; url: string },
  },
  'coach-invitation-new': {
    defaultSubject: emailSubjects['coach-invitation-new'],
    props: {} as CoachInvitationNewProps,
  },
  'coach-invitation-existing': {
    defaultSubject: emailSubjects['coach-invitation-existing'],
    props: {} as CoachInvitationExistingProps,
  },
  'connect-nudge': {
    defaultSubject: emailSubjects['connect-nudge'],
    props: {} as {
      /** The coach who reminds the athlete to connect a watch */
      coachName: string;
      name?: string;
      url: string;
    },
  },
  'ai-access-request': {
    defaultSubject: emailSubjects['ai-access-request'],
    /** To an athlete: the coach who asks, and the settings where they decide */
    props: {} as { coachName: string; url: string },
  },
  'athlete-waiting': {
    defaultSubject: emailSubjects['athlete-waiting'],
    props: {} as AthleteWaitingProps,
  },
  'athlete-joined': {
    defaultSubject: emailSubjects['athlete-joined'],
    /** To a coach: who joined, and their calendar, where planning starts */
    props: {} as { athleteName: string; url: string; inviteUrl: string },
  },
  'club-invitation': {
    defaultSubject: emailSubjects['club-invitation'],
    props: {} as {
      clubName: string;
      inviterName: string;
      url: string;
      /** COACH invites to coach, ATHLETE to train */
      role: 'ATHLETE' | 'COACH';
    },
  },
  'signup-notification': {
    defaultSubject: emailSubjects['signup-notification'],
    props: {} as { email: string; firstName?: string; lastName?: string },
  },
  'coach-search-request': {
    defaultSubject: emailSubjects['coach-search-request'],
    // The athlete asked to be contacted: their email is how to answer
    props: {} as Pick<
      CoachSearchRequestDto,
      'sport' | 'goal' | 'format' | 'budget'
    > & {
      email: string;
      firstName: string;
      /** The coach's language; `language` is the email's */
      coachLanguage: CoachSearchRequestDto['language'];
      city: string | null;
    },
  },
  'coach-signup-notification': {
    defaultSubject: emailSubjects['coach-signup-notification'],
    props: {} as {
      email: string;
      firstName: string;
      teamSize: Exclude<CoachTeamSize, 'STARTING'>;
      tool?: CoachCurrentTool;
      source?: AcquisitionSource;
      /** The closest thing to a country we store */
      timeZone?: string;
    },
  },
  'organisation-quote-request': {
    defaultSubject: emailSubjects['organisation-quote-request'],
    // The structure asked for a quote: their email is where it goes
    props: {} as OrganisationQuoteRequestDto,
  },
  'migration-help-request': {
    defaultSubject: emailSubjects['migration-help-request'],
    // The coach asked to be contacted: their email is how to answer
    props: {} as MigrationHelpRequestDto & {
      email: string;
      firstName: string;
    },
  },
  'migration-review': {
    defaultSubject: emailSubjects['migration-review'],
    props: {} as {
      /**
       * It reached the team, the user handed it over, it is ready after the
       * team's work, or it was read days ago and waits for the user
       */
      stage: 'received' | 'assisted' | 'ready' | 'waiting';
      /** The platform's name; null for files of any tool */
      source: string | null;
      url: string;
    },
  },
  'migration-review-team': {
    defaultSubject: emailSubjects['migration-review-team'],
    // Replying answers the user: their email is how to reach them
    props: {} as {
      reason: 'assisted' | 'unreadable' | 'error';
      migrationImportId: number;
      firstName: string;
      email: string;
      source: string;
      /** "3 files, 284 MB" */
      files: string;
      target: 'self' | 'athlete' | 'library';
      unreadableCount: number;
      error: string | null;
      note: string | null;
    },
  },
} as const;

export type EmailId = keyof typeof emailLibrary;

export type EmailFromId<E extends EmailId> = (typeof emailLibrary)[E];

export type EmailPropsFromId<I extends EmailId> =
  (typeof emailLibrary)[I]['props'];
