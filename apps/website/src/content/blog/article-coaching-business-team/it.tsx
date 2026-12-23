import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentIt() {
  return (
    <div>
      <p>
        Un'azienda di coaching con otto allenatori non è otto allenatori. Gli
        atleti cambiano allenatore, qualcuno sostituisce durante le ferie, un
        capo allenatore controlla i piani, e l'atleta si iscrive sul tuo sito,
        non su quello di un fornitore di software. La maggior parte dei software
        di coaching è pensata per un allenatore e i suoi atleti, poi venduta a
        licenza. Ecco cosa verificare quando ne scegli uno per un team.
      </p>
      <h2>Ti serve davvero un'organizzazione?</h2>
      <p>
        Se ogni allenatore tiene i propri atleti, i propri prezzi e il proprio
        nome, no: ogni allenatore sottoscrive il proprio piano Coach, e costa
        meno. Una società di corsa o di triathlon che condivide le sedute tra i
        membri ha il suo piano Club. Un'organizzazione è per un team i cui
        allenatori condividono atleti, un marchio e una fatturazione.
      </p>
      <h2>1. Ruoli che rispecchiano il vostro modo di lavorare</h2>
      <p>
        Proprietari, amministratori, allenatori e assistenti non fanno lo stesso
        lavoro. Verifica che un allenatore possa seguire qualsiasi atleta
        dell'azienda, che un assistente veda solo gli atleti dei suoi gruppi, e
        che passare un atleta a un altro allenatore conservi tutto il suo
        storico.
      </p>
      <h2>2. Un prezzo per atleti, non per allenatore</h2>
      <p>
        Il prezzo a licenza ti penalizza quando assumi. Cerca un prezzo fissato
        in base al numero di atleti, con allenatori e assistenti senza costi
        aggiuntivi, così che aggiungere un allenatore part-time in primavera non
        cambi la fattura. E i tuoi atleti non dovrebbero aver bisogno di un
        abbonamento proprio per ricevere le sedute sull'orologio.
      </p>
      <h2>3. Il tuo marchio e la tua fatturazione</h2>
      <p>
        I tuoi atleti comprano il tuo coaching, non uno strumento. Chiedi se
        possono aprire la piattaforma al tuo indirizzo, con il tuo nome e i tuoi
        colori, e se un'iscrizione a pagamento sul tuo sito può aprire il loro
        account e collegarli al loro allenatore. Su OpenAthlete, il collegamento
        con la fatturazione passa dall'API documentata che usano le nostre
        stesse app; il tuo marchio non è ancora realizzato ed è pianificato con
        le prime organizzazioni durante l'avvio. Fai a ogni fornitore la stessa
        domanda: cosa funziona oggi, e cosa è una promessa?
      </p>
      <h2>4. Dove stanno i dati, e come escono</h2>
      <p>
        Gestisci dati sanitari di decine di persone. Scopri dove sono i server
        (OpenAthlete gira su OVHcloud in Francia, con backup cifrati presso un
        altro fornitore), leggi le condizioni sul trattamento dei dati e
        verifica che l'intera azienda possa esportare i propri dati in un solo
        file. Uno strumento che non puoi lasciare è uno strumento che può alzare
        i prezzi.
      </p>
      <h2>5. Un passaggio che non ferma l'allenamento</h2>
      <p>
        La parte difficile del cambio non è il nuovo strumento, sono i vecchi
        dati. Lo storico si importa da TrainingPeaks, intervals.icu, Strava e
        Garmin; le librerie di allenamenti da intervals.icu e da file di
        allenamento. Per un intero team, chiedi aiuto con le esportazioni e la
        lista degli inviti.{' '}
        <Link href="/it/blog/migrate-coaching-team-in-a-weekend">
          Come un allenatore ha trasferito 20 atleti in un fine settimana
        </Link>
        .
      </p>
      <h2>Prova prima con due allenatori</h2>
      <p>
        Non spostare tutta l'azienda in una volta. Inizia con un pilota di{' '}
        {ORGANISATION_PILOT.days} giorni con {ORGANISATION_PILOT.coaches}{' '}
        allenatori e i loro atleti, poi decidi con settimane reali alle spalle.
        Prezzi pubblici, cosa funziona oggi e cosa è previsto sono nella{' '}
        <Link href="/it/organisations">pagina Organizzazioni</Link>.
      </p>
    </div>
  );
}
