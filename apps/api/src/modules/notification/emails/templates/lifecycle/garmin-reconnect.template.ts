import type { EmailLanguage } from '@openathlete/shared';

import { button, heading, note, paragraph, signature } from '../../core/blocks';
import { formatDay } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

/**
 * Sent once to whoever connected Garmin through the app an instance is
 * moving away from (see providers-sync/garmin-legacy.ts).
 */
const translations = {
  FR: {
    subject: 'Reconnectez Garmin pour garder votre synchro',
    preview: 'Une minute, une seule fois.',
    why: "Garmin a validé OpenAthlete comme partenaire de production. C'est une bonne nouvelle, avec une étape de votre côté : Garmin rattache chaque connexion à l'accès avec lequel elle a été faite, et la vôtre doit être refaite avec le nouveau.",
    how: "Cela prend moins d'une minute : ouvrez vos connexions, choisissez « Reconnecter » sur Garmin Connect et acceptez sur la page de Garmin. Votre historique, vos réglages et vos séances planifiées ne bougent pas.",
    until: (day: string) =>
      `La connexion actuelle fonctionne jusqu'au ${day}. Ensuite, vos nouvelles activités n'arriveront plus et vos séances ne partiront plus vers votre montre tant que vous ne l'aurez pas refaite.`,
    soon: "La connexion actuelle s'arrêtera bientôt : vos nouvelles activités n'arriveront plus et vos séances ne partiront plus vers votre montre tant que vous ne l'aurez pas refaite.",
    button: 'Reconnecter Garmin Connect',
    note: 'Sur la page de Garmin, vous choisissez de nouveau ce que vous partagez. Rien d’autre ne change.',
  },
  EN: {
    subject: 'Reconnect Garmin to keep your sync',
    preview: 'One minute, once.',
    why: 'Garmin has approved OpenAthlete as a production partner. Good news, with one step on your side: Garmin ties each connection to the access it was made with, and yours has to be made again with the new one.',
    how: 'It takes under a minute: open your connections, choose "Reconnect" on Garmin Connect and accept on Garmin\'s page. Your history, settings and planned sessions stay as they are.',
    until: (day: string) =>
      `The current connection works until ${day}. After that, new activities stop coming in and sessions stop reaching your watch until you connect again.`,
    soon: 'The current connection will stop soon: new activities will stop coming in and sessions will stop reaching your watch until you connect again.',
    button: 'Reconnect Garmin Connect',
    note: "On Garmin's page you choose again what you share. Nothing else changes.",
  },
  IT: {
    subject: 'Ricollega Garmin per mantenere la sincronizzazione',
    preview: 'Un minuto, una volta sola.',
    why: "Garmin ha approvato OpenAthlete come partner di produzione. È una buona notizia, con un passaggio da parte tua: Garmin lega ogni collegamento all'accesso con cui è stato fatto, e il tuo va rifatto con quello nuovo.",
    how: 'Ci vuole meno di un minuto: apri i tuoi collegamenti, scegli «Ricollega» su Garmin Connect e accetta sulla pagina di Garmin. Lo storico, le impostazioni e le sessioni pianificate restano come sono.',
    until: (day: string) =>
      `Il collegamento attuale funziona fino al ${day}. Dopo, le nuove attività non arriveranno più e le sessioni non raggiungeranno più l'orologio finché non lo rifai.`,
    soon: "Il collegamento attuale si fermerà presto: le nuove attività non arriveranno più e le sessioni non raggiungeranno più l'orologio finché non lo rifai.",
    button: 'Ricollega Garmin Connect',
    note: "Sulla pagina di Garmin scegli di nuovo cosa condividere. Nient'altro cambia.",
  },
  ES: {
    subject: 'Vuelve a conectar Garmin para mantener la sincronización',
    preview: 'Un minuto, una sola vez.',
    why: 'Garmin ha aprobado OpenAthlete como socio de producción. Es una buena noticia, con un paso por tu parte: Garmin vincula cada conexión al acceso con el que se hizo, y la tuya hay que hacerla de nuevo con el nuevo.',
    how: 'Lleva menos de un minuto: abre tus conexiones, elige «Reconectar» en Garmin Connect y acepta en la página de Garmin. Tu historial, tus ajustes y tus sesiones planificadas se quedan como están.',
    until: (day: string) =>
      `La conexión actual funciona hasta el ${day}. Después, las nuevas actividades dejarán de llegar y las sesiones dejarán de enviarse a tu reloj hasta que la hagas de nuevo.`,
    soon: 'La conexión actual dejará de funcionar pronto: las nuevas actividades dejarán de llegar y las sesiones dejarán de enviarse a tu reloj hasta que la hagas de nuevo.',
    button: 'Reconectar Garmin Connect',
    note: 'En la página de Garmin eliges de nuevo qué compartes. Nada más cambia.',
  },
  PT_BR: {
    subject: 'Reconecte o Garmin para manter a sincronização',
    preview: 'Um minuto, uma única vez.',
    why: 'A Garmin aprovou o OpenAthlete como parceiro de produção. É uma boa notícia, com um passo do seu lado: a Garmin vincula cada conexão ao acesso com que ela foi feita, e a sua precisa ser refeita com o novo.',
    how: 'Leva menos de um minuto: abra suas conexões, escolha "Reconectar" no Garmin Connect e aceite na página da Garmin. Seu histórico, suas configurações e seus treinos planejados continuam como estão.',
    until: (day: string) =>
      `A conexão atual funciona até ${day}. Depois, as novas atividades deixam de chegar e os treinos deixam de ir para o seu relógio até você refazê-la.`,
    soon: 'A conexão atual vai parar em breve: as novas atividades deixarão de chegar e os treinos deixarão de ir para o seu relógio até você refazê-la.',
    button: 'Reconectar Garmin Connect',
    note: 'Na página da Garmin você escolhe de novo o que compartilha. Nada mais muda.',
  },
  DE: {
    subject: 'Garmin neu verbinden, damit die Synchronisierung weiterläuft',
    preview: 'Eine Minute, ein einziges Mal.',
    why: 'Garmin hat OpenAthlete als Produktionspartner freigegeben. Eine gute Nachricht, mit einem Schritt auf deiner Seite: Garmin bindet jede Verbindung an den Zugang, mit dem sie hergestellt wurde, und deine muss mit dem neuen erneut hergestellt werden.',
    how: 'Das dauert keine Minute: Öffne deine Verbindungen, wähle bei Garmin Connect „Neu verbinden“ und stimme auf der Seite von Garmin zu. Dein Verlauf, deine Einstellungen und deine geplanten Einheiten bleiben, wie sie sind.',
    until: (day: string) =>
      `Die bisherige Verbindung funktioniert bis zum ${day}. Danach kommen keine neuen Aktivitäten mehr an und keine Einheiten mehr auf deine Uhr, bis du sie erneut herstellst.`,
    soon: 'Die bisherige Verbindung endet bald: Dann kommen keine neuen Aktivitäten mehr an und keine Einheiten mehr auf deine Uhr, bis du sie erneut herstellst.',
    button: 'Garmin Connect neu verbinden',
    note: 'Auf der Seite von Garmin wählst du erneut, was du teilst. Sonst ändert sich nichts.',
  },
  PL: {
    subject: 'Połącz Garmin ponownie, aby zachować synchronizację',
    preview: 'Minuta, tylko raz.',
    why: 'Garmin zatwierdził OpenAthlete jako partnera produkcyjnego. To dobra wiadomość, z jednym krokiem po Twojej stronie: Garmin wiąże każde połączenie z dostępem, przez który je utworzono, a Twoje trzeba utworzyć ponownie przez nowy.',
    how: 'Zajmie to mniej niż minutę: otwórz swoje połączenia, wybierz „Połącz ponownie” przy Garmin Connect i zaakceptuj na stronie Garmin. Historia, ustawienia i zaplanowane treningi pozostają bez zmian.',
    until: (day: string) =>
      `Obecne połączenie działa do ${day}. Potem nowe aktywności przestaną przychodzić, a treningi przestaną trafiać na zegarek, dopóki nie połączysz ponownie.`,
    soon: 'Obecne połączenie wkrótce przestanie działać: nowe aktywności przestaną przychodzić, a treningi przestaną trafiać na zegarek, dopóki nie połączysz ponownie.',
    button: 'Połącz ponownie Garmin Connect',
    note: 'Na stronie Garmin ponownie wybierasz, co udostępniasz. Nic więcej się nie zmienia.',
  },
  NL: {
    subject: 'Koppel Garmin opnieuw om je synchronisatie te behouden',
    preview: 'Eén minuut, één keer.',
    why: 'Garmin heeft OpenAthlete goedgekeurd als productiepartner. Goed nieuws, met één stap aan jouw kant: Garmin verbindt elke koppeling aan de toegang waarmee ze is gemaakt, en de jouwe moet opnieuw worden gemaakt met de nieuwe.',
    how: 'Het kost minder dan een minuut: open je koppelingen, kies "Opnieuw koppelen" bij Garmin Connect en ga akkoord op de pagina van Garmin. Je geschiedenis, instellingen en geplande trainingen blijven zoals ze zijn.',
    until: (day: string) =>
      `De huidige koppeling werkt tot ${day}. Daarna komen nieuwe activiteiten niet meer binnen en gaan trainingen niet meer naar je horloge tot je opnieuw koppelt.`,
    soon: 'De huidige koppeling stopt binnenkort: nieuwe activiteiten komen dan niet meer binnen en trainingen gaan niet meer naar je horloge tot je opnieuw koppelt.',
    button: 'Garmin Connect opnieuw koppelen',
    note: 'Op de pagina van Garmin kies je opnieuw wat je deelt. Verder verandert er niets.',
  },
} satisfies Record<EmailLanguage, unknown>;

export function buildGarminReconnectEmail(
  props: LifecycleEmailProps & {
    /** Last day the former connection works, when the instance says one */
    until: Date | null;
    connectionsUrl: string;
  },
): LifecycleEmail {
  const { language } = props;
  const t = translations[language];
  return {
    subject: t.subject,
    ...renderEmail({
      language,
      title: t.subject,
      preview: t.preview,
      footer: props.footer,
      blocks: [
        heading(t.subject),
        paragraph(greeting(language, props.name)),
        paragraph(t.why),
        paragraph(t.how),
        paragraph(
          props.until ? t.until(formatDay(language, props.until)) : t.soon,
        ),
        button({ href: props.connectionsUrl, label: t.button }),
        note(t.note),
        signature(props.signature),
      ],
    }),
  };
}
