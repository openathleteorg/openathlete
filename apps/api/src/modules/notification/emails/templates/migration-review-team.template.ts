import { EmailLanguage, EmailPropsFromId } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { facts, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

type Reason = EmailPropsFromId<'migration-review-team'>['reason'];

interface Translation {
  title: Record<Reason, string>;
  intro: (name: string, id: number) => string;
  reply: (name: string) => string;
  labels: Record<
    'email' | 'source' | 'files' | 'target' | 'unreadable' | 'error' | 'note',
    string
  >;
  targets: Record<'self' | 'athlete' | 'library', string>;
  rerun: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    title: {
      assisted: 'Un usuario nos confía su importación',
      unreadable: 'Una importación necesita una revisión',
      error: 'Una importación ha fallado',
    },
    intro: (name, id) => `${name} espera la importación ${id}.`,
    reply: (name) =>
      `Responde a este correo para escribir a ${name}. Le hemos prometido noticias en 48 horas laborables.`,
    labels: {
      email: 'Correo electrónico',
      source: 'Plataforma',
      files: 'Archivos',
      target: 'Destino',
      unreadable: 'Archivos no leídos',
      error: 'Error',
      note: 'Su mensaje',
    },
    targets: {
      self: 'Su propio calendario',
      athlete: 'El calendario de un atleta',
      library: 'Su biblioteca',
    },
    rerun:
      'Tras adaptar el importador: openathlete migration-analyze <id> --yes. El usuario recibe un correo cuando está lista.',
  },
  FR: {
    title: {
      assisted: 'Un utilisateur nous confie son import',
      unreadable: 'Un import attend une revue',
      error: 'Un import a échoué',
    },
    intro: (name, id) => `${name} attend l’import ${id}.`,
    reply: (name) =>
      `Répondez à cet e-mail pour écrire à ${name}. Nous lui avons promis des nouvelles sous 48 heures ouvrées.`,
    labels: {
      email: 'E-mail',
      source: 'Plateforme',
      files: 'Fichiers',
      target: 'Destination',
      unreadable: 'Fichiers non lus',
      error: 'Erreur',
      note: 'Son message',
    },
    targets: {
      self: 'Son propre calendrier',
      athlete: 'Le calendrier d’un athlète',
      library: 'Sa bibliothèque',
    },
    rerun:
      'Après adaptation de l’import : openathlete migration-analyze <id> --yes. L’utilisateur reçoit un e-mail quand c’est prêt.',
  },
  EN: {
    title: {
      assisted: 'A user hands us their import',
      unreadable: 'An import needs a review',
      error: 'An import failed',
    },
    intro: (name, id) => `${name} is waiting for import ${id}.`,
    reply: (name) =>
      `Reply to this email to write to ${name}. We promised news within 2 working days.`,
    labels: {
      email: 'Email',
      source: 'Platform',
      files: 'Files',
      target: 'Destination',
      unreadable: 'Files not read',
      error: 'Error',
      note: 'Their message',
    },
    targets: {
      self: 'Their own calendar',
      athlete: 'An athlete’s calendar',
      library: 'Their library',
    },
    rerun:
      'Once the importer is adapted: openathlete migration-analyze <id> --yes. The user gets an email when it is ready.',
  },
  IT: {
    title: {
      assisted: 'Un utente ci affida la sua importazione',
      unreadable: 'Un’importazione attende una revisione',
      error: 'Un’importazione non è riuscita',
    },
    intro: (name, id) => `${name} attende l’importazione ${id}.`,
    reply: (name) =>
      `Rispondi a questa email per scrivere a ${name}. Gli abbiamo promesso notizie entro 2 giorni lavorativi.`,
    labels: {
      email: 'Email',
      source: 'Piattaforma',
      files: 'File',
      target: 'Destinazione',
      unreadable: 'File non letti',
      error: 'Errore',
      note: 'Il suo messaggio',
    },
    targets: {
      self: 'Il proprio calendario',
      athlete: 'Il calendario di un atleta',
      library: 'La propria libreria',
    },
    rerun:
      'Dopo aver adattato l’importazione: openathlete migration-analyze <id> --yes. L’utente riceve un’email quando è pronta.',
  },
  PT_BR: {
    title: {
      assisted: 'Um usuário nos confia sua importação',
      unreadable: 'Uma importação aguarda revisão',
      error: 'Uma importação falhou',
    },
    intro: (name, id) => `${name} aguarda a importação ${id}.`,
    reply: (name) =>
      `Responda a este e-mail para escrever para ${name}. Prometemos notícias em até 2 dias úteis.`,
    labels: {
      email: 'E-mail',
      source: 'Plataforma',
      files: 'Arquivos',
      target: 'Destino',
      unreadable: 'Arquivos não lidos',
      error: 'Erro',
      note: 'Mensagem',
    },
    targets: {
      self: 'O próprio calendário',
      athlete: 'O calendário de um atleta',
      library: 'A própria biblioteca',
    },
    rerun:
      'Depois de adaptar a importação: openathlete migration-analyze <id> --yes. O usuário recebe um e-mail quando estiver pronta.',
  },
  DE: {
    title: {
      assisted: 'Jemand vertraut uns seinen Import an',
      unreadable: 'Ein Import wartet auf eine Prüfung',
      error: 'Ein Import ist fehlgeschlagen',
    },
    intro: (name, id) => `${name} wartet auf Import ${id}.`,
    reply: (name) =>
      `Antworte auf diese E-Mail, um ${name} zu schreiben. Wir haben Neuigkeiten innerhalb von 2 Werktagen versprochen.`,
    labels: {
      email: 'E-Mail',
      source: 'Plattform',
      files: 'Dateien',
      target: 'Ziel',
      unreadable: 'Nicht gelesene Dateien',
      error: 'Fehler',
      note: 'Nachricht',
    },
    targets: {
      self: 'Eigener Kalender',
      athlete: 'Kalender eines Athleten',
      library: 'Eigene Bibliothek',
    },
    rerun:
      'Nach Anpassung des Imports: openathlete migration-analyze <id> --yes. Die Person bekommt eine E-Mail, sobald er bereit ist.',
  },
  PL: {
    title: {
      assisted: 'Użytkownik powierza nam swój import',
      unreadable: 'Import czeka na przegląd',
      error: 'Import się nie powiódł',
    },
    intro: (name, id) => `${name} czeka na import ${id}.`,
    reply: (name) =>
      `Odpowiedz na tę wiadomość, aby napisać do: ${name}. Obiecaliśmy odpowiedź w ciągu 2 dni roboczych.`,
    labels: {
      email: 'E-mail',
      source: 'Platforma',
      files: 'Pliki',
      target: 'Miejsce docelowe',
      unreadable: 'Nieodczytane pliki',
      error: 'Błąd',
      note: 'Wiadomość',
    },
    targets: {
      self: 'Własny kalendarz',
      athlete: 'Kalendarz zawodnika',
      library: 'Własna biblioteka',
    },
    rerun:
      'Po dostosowaniu importu: openathlete migration-analyze <id> --yes. Użytkownik dostanie e-mail, gdy będzie gotowy.',
  },
  NL: {
    title: {
      assisted: 'Iemand vertrouwt ons zijn import toe',
      unreadable: 'Een import wacht op controle',
      error: 'Een import is mislukt',
    },
    intro: (name, id) => `${name} wacht op import ${id}.`,
    reply: (name) =>
      `Beantwoord deze e-mail om ${name} te schrijven. We hebben nieuws binnen 2 werkdagen beloofd.`,
    labels: {
      email: 'E-mail',
      source: 'Platform',
      files: 'Bestanden',
      target: 'Bestemming',
      unreadable: 'Niet gelezen bestanden',
      error: 'Fout',
      note: 'Bericht',
    },
    targets: {
      self: 'Eigen kalender',
      athlete: 'Kalender van een atleet',
      library: 'Eigen bibliotheek',
    },
    rerun:
      'Na aanpassing van de import: openathlete migration-analyze <id> --yes. De gebruiker krijgt een e-mail zodra hij klaar is.',
  },
};

/** Tells the instance's team that someone waits for them on an import */
export function buildMigrationReviewTeamEmail({
  reason,
  migrationImportId,
  firstName,
  email,
  source,
  files,
  target,
  unreadableCount,
  error,
  note: message,
  language = Language.FR,
}: EmailPropsFromId<'migration-review-team'> & { language?: EmailLanguage }) {
  const t = translations[language];
  const name = firstName || email;
  const title = `${t.title[reason]} (#${migrationImportId})`;
  return renderEmail({
    language,
    title,
    preview: t.intro(name, migrationImportId),
    blocks: [
      heading(title),
      paragraph(t.intro(name, migrationImportId)),
      facts([
        { label: t.labels.email, value: email },
        { label: t.labels.source, value: source },
        { label: t.labels.files, value: files },
        { label: t.labels.target, value: t.targets[target] },
        ...(unreadableCount > 0
          ? [{ label: t.labels.unreadable, value: String(unreadableCount) }]
          : []),
        ...(error ? [{ label: t.labels.error, value: error }] : []),
        ...(message ? [{ label: t.labels.note, value: message }] : []),
      ]),
      paragraph(t.reply(name)),
      note(t.rerun),
    ],
  });
}
