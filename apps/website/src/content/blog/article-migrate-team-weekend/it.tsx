import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentIt() {
  const p = articlePrices('it');
  return (
    <div>
      <p>
        Cambiare strumento con 20 atleti fa paura per un motivo semplice:
        nessuno deve saltare una seduta. Ecco un piano in due giorni, basato su
        ciò che l'importazione di OpenAthlete fa davvero, con ciò che richiede
        tempo e ciò che non ne richiede.
      </p>
      <h2>Prima di iniziare: non interrompere nulla</h2>
      <p>
        Tieni aperto il tuo vecchio strumento fino a domenica sera. Su
        TrainingPeaks l'esportazione in blocco è una funzione Premium: esporta
        prima che finisca l'abbonamento. I tuoi atleti continuano ad allenarsi
        durante il passaggio, e un'esportazione più recente importata dopo non
        crea doppioni.
      </p>
      <h2>Sabato mattina: la tua libreria</h2>
      <p>
        Crea il tuo account coach, gratis, poi apri Impostazioni &gt; Connettori
        &gt; Importa da un'altra piattaforma. Importa prima solo nella tua
        libreria: i tuoi allenamenti strutturati arrivano con i loro obiettivi,
        ordinati in cartelle.
      </p>
      <p>
        Da TrainingPeaks, carica gli allenamenti esportati in .zwo, .fit, .erg o
        .mrc. Da intervals.icu basta una chiave API. Nolio e Final Surge
        esportano una seduta alla volta: inizia dalle venti che riutilizzi di
        più. I dettagli per piattaforma:{' '}
        <Link href="/it/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/it/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/it/switch/nolio">Nolio</Link>,{' '}
        <Link href="/it/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Sabato pomeriggio: gli inviti</h2>
      <p>
        Incolla la tua lista di indirizzi o condividi il tuo link di invito. Un
        atleta senza account riceve un link di registrazione; chi ne ha già uno
        accetta con un clic. Digli due cose: non pagano nulla e conservano il
        loro storico.
      </p>
      <h2>Sabato sera: gli orologi</h2>
      <p>
        Ogni atleta collega il proprio orologio e Strava. Strava recupera tutto
        lo storico, Garmin e Suunto gli ultimi 30 giorni. Anche COROS invia
        tutto lo storico, ma 50 file al giorno: qualche anno richiede diversi
        giorni. Record e carico di allenamento si ricalcolano da lì.
      </p>
      <h2>Domenica: i calendari</h2>
      <p>
        Da TrainingPeaks è un'esportazione per atleta, una decina di minuti
        ciascuna: calcola da tre a quattro ore per venti atleti. Scegli l'atleta
        al momento dell'importazione. Le sue sedute pianificate, passate e
        future, arrivano negli stessi giorni, con i commenti. Ogni importazione
        mostra un'anteprima prima di creare qualcosa e si annulla con un clic.
      </p>
      <p>
        Da intervals.icu, un identificativo per atleta. Da Nolio o Final Surge
        non c'è un calendario da importare: pianifica la settimana successiva
        dalla tua libreria, trascinando le sedute sul calendario di ciascuno.
      </p>
      <p>
        Domenica sera, controlla una seduta del lunedì su un orologio: le sedute
        pianificate vanno su Garmin, COROS e Suunto. Gli atleti con Polar
        seguono le tue sedute nel loro calendario.
      </p>
      <h2>Quanto costa</h2>
      <p>
        I tuoi atleti non pagano nulla. Per te, {p.free} atleti sono gratis. Al
        sesto, Coach parte da solo per {p.days} giorni, senza carta, fino a{' '}
        {p.coach} atleti. Per venti serve Coach Pro: {p.coachProYear} all'anno,
        senza limite di atleti. Attivalo prima di invitare il sedicesimo. È un
        prezzo fisso, mai per atleta. Prezzi verificati l'11 dicembre 2026; i
        dettagli sono nella <Link href="/it/coaches">pagina coach</Link>.
      </p>
      <h2>Non sei solo nel passaggio</h2>
      <p>
        Un'esportazione che non collabora, un'intera squadra da portare?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Fai il passaggio con noi
        </TrackedLink>
        . Ci mandi la tua esportazione e prepariamo la tua libreria e gli
        inviti.
      </p>
    </div>
  );
}
