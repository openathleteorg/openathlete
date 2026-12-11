import { EmailLanguage, EmailPropsFromId } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { button, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

interface Stage {
  title: string;
  body: (source: string | null) => string;
}

interface Translation {
  received: Stage;
  /** The user handed it to the team themselves */
  assisted: Stage;
  ready: Stage;
  /** Read days ago, never confirmed */
  waiting: Stage;
  button: string;
  reply: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    received: {
      title: 'Nos encargamos de tu importación',
      body: (source) =>
        `No hemos podido leer automáticamente una parte de ${source ? `tu exportación de ${source}` : 'tu exportación'}. Alguien del equipo se encarga y tendrás noticias en un plazo de 48 horas laborables. No tienes nada que hacer.`,
    },
    assisted: {
      title: 'Hemos recibido tu exportación',
      body: (source) =>
        `Gracias por confiarnos ${source ? `tu exportación de ${source}` : 'tu exportación'}. Alguien del equipo se encarga y tendrás noticias en un plazo de 48 horas laborables.`,
    },
    ready: {
      title: 'Tu importación está lista',
      body: (source) =>
        `Hemos adaptado la importación a ${source ? `tu exportación de ${source}` : 'tu exportación'}. Revisa lo que se va a importar y confírmalo.`,
    },
    waiting: {
      title: 'Tu importación te espera',
      body: (source) =>
        `${source ? `Tu exportación de ${source}` : 'Tu exportación'} ya está leída. Solo queda revisar lo que se va a importar y confirmarlo: no se importa nada sin ti. Sin confirmación, tus archivos se eliminarán dentro de unas semanas.`,
    },
    button: 'Ver la importación',
    reply: '¿Una pregunta o un detalle que contarnos? Responde a este correo.',
  },
  FR: {
    received: {
      title: 'Nous nous occupons de votre import',
      body: (source) =>
        `Une partie de ${source ? `votre export ${source}` : 'votre export'} n’a pas pu être lue automatiquement. Quelqu’un de l’équipe s’en occupe : vous aurez des nouvelles sous 48 heures ouvrées. Vous n’avez rien à faire.`,
    },
    assisted: {
      title: 'Nous avons bien reçu votre export',
      body: (source) =>
        `Merci de nous confier ${source ? `votre export ${source}` : 'votre export'}. Quelqu’un de l’équipe s’en occupe : vous aurez des nouvelles sous 48 heures ouvrées.`,
    },
    ready: {
      title: 'Votre import est prêt',
      body: (source) =>
        `Nous avons adapté l’import à ${source ? `votre export ${source}` : 'votre export'}. Vérifiez ce qui sera importé, puis confirmez.`,
    },
    waiting: {
      title: 'Votre import vous attend',
      body: (source) =>
        `${source ? `Votre export ${source}` : 'Votre export'} est lu. Il ne reste qu’à vérifier ce qui sera importé, puis confirmer : rien n’est importé sans vous. Sans confirmation, vos fichiers seront supprimés d’ici quelques semaines.`,
    },
    button: 'Voir l’import',
    reply: 'Une question, un détail à nous dire ? Répondez à cet e-mail.',
  },
  EN: {
    received: {
      title: 'We are taking care of your import',
      body: (source) =>
        `Part of ${source ? `your ${source} export` : 'your export'} could not be read automatically. Someone from the team is on it, and you will hear from us within 2 working days. There is nothing you need to do.`,
    },
    assisted: {
      title: 'We received your export',
      body: (source) =>
        `Thank you for handing us ${source ? `your ${source} export` : 'your export'}. Someone from the team is on it, and you will hear from us within 2 working days.`,
    },
    ready: {
      title: 'Your import is ready',
      body: (source) =>
        `We adapted the import to ${source ? `your ${source} export` : 'your export'}. Check what will be imported, then confirm.`,
    },
    waiting: {
      title: 'Your import is waiting for you',
      body: (source) =>
        `${source ? `Your ${source} export` : 'Your export'} has been read. All that is left is to check what will be imported and confirm: nothing is imported without you. Without a confirmation, your files are deleted in a few weeks.`,
    },
    button: 'See the import',
    reply: 'A question, or something to tell us? Reply to this email.',
  },
  IT: {
    received: {
      title: 'Ci occupiamo della tua importazione',
      body: (source) =>
        `Una parte della ${source ? `tua esportazione da ${source}` : 'tua esportazione'} non è stata letta automaticamente. Qualcuno del team se ne occupa e avrai notizie entro 2 giorni lavorativi. Non devi fare nulla.`,
    },
    assisted: {
      title: 'Abbiamo ricevuto la tua esportazione',
      body: (source) =>
        `Grazie per averci affidato la ${source ? `tua esportazione da ${source}` : 'tua esportazione'}. Qualcuno del team se ne occupa e avrai notizie entro 2 giorni lavorativi.`,
    },
    ready: {
      title: 'La tua importazione è pronta',
      body: (source) =>
        `Abbiamo adattato l’importazione alla ${source ? `tua esportazione da ${source}` : 'tua esportazione'}. Controlla cosa verrà importato, poi conferma.`,
    },
    waiting: {
      title: 'La tua importazione ti aspetta',
      body: (source) =>
        `${source ? `La tua esportazione di ${source}` : 'La tua esportazione'} è stata letta. Resta solo da controllare cosa verrà importato e confermare: non importiamo nulla senza di te. Senza conferma, i tuoi file verranno eliminati tra qualche settimana.`,
    },
    button: 'Vedi l’importazione',
    reply: 'Una domanda o un dettaglio da dirci? Rispondi a questa email.',
  },
  PT_BR: {
    received: {
      title: 'Estamos cuidando da sua importação',
      body: (source) =>
        `Uma parte da ${source ? `sua exportação do ${source}` : 'sua exportação'} não pôde ser lida automaticamente. Alguém da equipe está cuidando disso, e você terá notícias em até 2 dias úteis. Você não precisa fazer nada.`,
    },
    assisted: {
      title: 'Recebemos sua exportação',
      body: (source) =>
        `Obrigado por nos confiar ${source ? `sua exportação do ${source}` : 'sua exportação'}. Alguém da equipe está cuidando disso, e você terá notícias em até 2 dias úteis.`,
    },
    ready: {
      title: 'Sua importação está pronta',
      body: (source) =>
        `Adaptamos a importação à ${source ? `sua exportação do ${source}` : 'sua exportação'}. Confira o que será importado e confirme.`,
    },
    waiting: {
      title: 'Sua importação está esperando por você',
      body: (source) =>
        `${source ? `Sua exportação do ${source}` : 'Sua exportação'} já foi lida. Só falta conferir o que será importado e confirmar: nada é importado sem você. Sem confirmação, seus arquivos serão apagados em algumas semanas.`,
    },
    button: 'Ver a importação',
    reply: 'Alguma dúvida ou detalhe para nos contar? Responda a este e-mail.',
  },
  DE: {
    received: {
      title: 'Wir kümmern uns um deinen Import',
      body: (source) =>
        `Ein Teil ${source ? `deines ${source}-Exports` : 'deines Exports'} konnte nicht automatisch gelesen werden. Jemand aus dem Team kümmert sich darum, du hörst innerhalb von 2 Werktagen von uns. Du musst nichts tun.`,
    },
    assisted: {
      title: 'Wir haben deinen Export erhalten',
      body: (source) =>
        `Danke, dass du uns ${source ? `deinen ${source}-Export` : 'deinen Export'} anvertraust. Jemand aus dem Team kümmert sich darum, du hörst innerhalb von 2 Werktagen von uns.`,
    },
    ready: {
      title: 'Dein Import ist bereit',
      body: (source) =>
        `Wir haben den Import an ${source ? `deinen ${source}-Export` : 'deinen Export'} angepasst. Prüfe, was importiert wird, und bestätige.`,
    },
    waiting: {
      title: 'Dein Import wartet auf dich',
      body: (source) =>
        `${source ? `Dein ${source}-Export` : 'Dein Export'} ist gelesen. Du musst nur noch prüfen, was importiert wird, und bestätigen: Ohne dich wird nichts importiert. Ohne Bestätigung werden deine Dateien in einigen Wochen gelöscht.`,
    },
    button: 'Import ansehen',
    reply: 'Eine Frage oder ein Detail für uns? Antworte auf diese E-Mail.',
  },
  PL: {
    received: {
      title: 'Zajmujemy się Twoim importem',
      body: (source) =>
        `Części ${source ? `Twojego eksportu z ${source}` : 'Twojego eksportu'} nie udało się odczytać automatycznie. Ktoś z zespołu się tym zajmuje, odezwiemy się w ciągu 2 dni roboczych. Nie musisz nic robić.`,
    },
    assisted: {
      title: 'Otrzymaliśmy Twój eksport',
      body: (source) =>
        `Dziękujemy za powierzenie nam ${source ? `eksportu z ${source}` : 'eksportu'}. Ktoś z zespołu się tym zajmuje, odezwiemy się w ciągu 2 dni roboczych.`,
    },
    ready: {
      title: 'Twój import jest gotowy',
      body: (source) =>
        `Dostosowaliśmy import do ${source ? `Twojego eksportu z ${source}` : 'Twojego eksportu'}. Sprawdź, co zostanie zaimportowane, i potwierdź.`,
    },
    waiting: {
      title: 'Twój import czeka na Ciebie',
      body: (source) =>
        `${source ? `Twój eksport z ${source}` : 'Twój eksport'} jest już odczytany. Zostało tylko sprawdzić, co zostanie zaimportowane, i potwierdzić: bez Ciebie nic nie importujemy. Bez potwierdzenia Twoje pliki zostaną usunięte za kilka tygodni.`,
    },
    button: 'Zobacz import',
    reply: 'Masz pytanie albo coś do dodania? Odpowiedz na tę wiadomość.',
  },
  NL: {
    received: {
      title: 'We zorgen voor je import',
      body: (source) =>
        `Een deel van ${source ? `je ${source}-export` : 'je export'} kon niet automatisch gelezen worden. Iemand van het team gaat ermee aan de slag, je hoort binnen 2 werkdagen van ons. Je hoeft niets te doen.`,
    },
    assisted: {
      title: 'We hebben je export ontvangen',
      body: (source) =>
        `Bedankt dat je ons ${source ? `je ${source}-export` : 'je export'} toevertrouwt. Iemand van het team gaat ermee aan de slag, je hoort binnen 2 werkdagen van ons.`,
    },
    ready: {
      title: 'Je import is klaar',
      body: (source) =>
        `We hebben de import aangepast aan ${source ? `je ${source}-export` : 'je export'}. Controleer wat er geïmporteerd wordt en bevestig.`,
    },
    waiting: {
      title: 'Je import wacht op je',
      body: (source) =>
        `${source ? `Je ${source}-export` : 'Je export'} is gelezen. Je hoeft alleen nog te controleren wat er geïmporteerd wordt en te bevestigen: zonder jou wordt niets geïmporteerd. Zonder bevestiging worden je bestanden over een paar weken verwijderd.`,
    },
    button: 'Import bekijken',
    reply: 'Een vraag of iets om ons te vertellen? Beantwoord deze e-mail.',
  },
};

/**
 * Tells the user where their import stands while the team handles it: when
 * it reaches the team, and when it is ready to confirm
 */
export function buildMigrationReviewEmail({
  stage,
  source,
  url,
  language = Language.FR,
}: EmailPropsFromId<'migration-review'> & { language?: EmailLanguage }) {
  const t = translations[language];
  const { title, body } = t[stage];
  return renderEmail({
    language,
    title,
    preview: body(source),
    blocks: [
      heading(title),
      paragraph(body(source)),
      button({ href: url, label: t.button }),
      note(t.reply),
    ],
  });
}
