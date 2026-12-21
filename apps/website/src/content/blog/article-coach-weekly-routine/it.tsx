import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentIt() {
  const p = supporterPriceVars('it');
  return (
    <div>
      <p>
        Con cinque atleti puoi aprire ogni calendario tutti i giorni. Con venti,
        quell'abitudine ti mangia le serate, e l'atleta che aveva bisogno di te
        martedì aspetta ancora venerdì. La soluzione non è lavorare di più: è
        una routine fissa, in cui lo strumento ti dice chi guardare e tu dedichi
        il tuo tempo a quelle persone.
      </p>
      <h2>Lunedì mattina: chi ha bisogno di te?</h2>
      <p>
        Parti dalla panoramica del team, non dai calendari. Una tabella mostra
        per ogni atleta le sedute fatte rispetto a quelle pianificate, il
        volume, l'aderenza, e forma, fatica e freschezza. Sopra, un breve elenco
        di ciò che merita uno sguardo oggi: dolore segnalato dopo una seduta,
        con dove e quanto; nessuna attività da diversi giorni; messaggi che non
        hai letto.
      </p>
      <p>
        Aggiungi avvisi sulle metriche che ti interessano, come una frequenza
        cardiaca a riposo che sale. Poi apri solo gli atleti di quell'elenco.
        Quasi tutti i lunedì sono tre o quattro persone su venti.
      </p>
      <h2>Chiedere invece di indovinare</h2>
      <p>
        I numeri dicono cosa è successo, non come è stato vissuto. Un breve
        questionario inviato ogni settimana (fatica, sonno, stress, com'è andata
        la settimana) coglie ciò che un orologio non registra mai: un nuovo
        lavoro, un figlio malato, un ginocchio che fa male in discesa. Crealo
        una volta da un modello, invialo ogni settimana dal suo calendario e
        leggi le risposte accanto all'allenamento.{' '}
        <Link href="/it/features/athlete-questionnaires">
          Come funzionano i questionari per gli atleti
        </Link>
        .
      </p>
      <h2>Leggere nove giorni in trenta secondi</h2>
      <p>
        Quando apri un atleta che non guardi da un po', chiedi un riepilogo:
        cosa è andato bene, cosa richiede il tuo intervento, cosa potresti fare.
        Legge le sue sedute, le sue risposte e i suoi commenti dalla tua ultima
        visita. Sotto un commento puoi ottenere una bozza di risposta che parte
        dalle sue parole. La modifichi e la invii: nulla viene mai inviato al
        posto tuo. Questi aiuti per l'allenatore sono inclusi nei piani Coach;{' '}
        <Link href="/it/features/ai-coach">
          cosa leggono e cosa non fanno mai
        </Link>
        .
      </p>
      <h2>Pianificare una volta per più atleti</h2>
      <p>
        Venti atleti raramente hanno bisogno di venti settimane diverse. Scrivi
        una seduta o una settimana una volta, in percentuale della soglia, della
        VAM o dell'FTP, poi copiala a più atleti: ognuno la riceve nelle proprie
        zone, e vedi chi non ha una soglia prima che arrivi. Se scrivi le tue
        settimane in una nota o in un foglio di calcolo, incolla il testo o uno
        screenshot sul calendario e controlla le sedute che crea.
      </p>
      <p>
        Le sedute arrivano sugli orologi Garmin, COROS o Suunto degli atleti.
        Smetti di rispondere a «che andatura era?» il sabato mattina.
      </p>
      <h2>Venerdì: chiudere il cerchio</h2>
      <p>
        Quindici minuti il venerdì: rispondi ai commenti delle sedute ancora
        aperti, salva come nota dell'allenatore ciò che un atleta ha detto di
        sfuggita e controlla che la settimana successiva sia pianificata per
        tutti. Il lunedì, la panoramica riparte da un elenco pulito.
      </p>
      <h2>Quanto costa</h2>
      <p>
        I tuoi atleti non pagano nulla. Alleni {p.free} atleti gratis. Coach
        costa {p.coachYear} all'anno fino a {p.coach} atleti, Coach Pro{' '}
        {p.coachProYear} all'anno senza limite di atleti, e il primo piano Coach
        non addebita nulla per {p.days} giorni. Un prezzo fisso, mai per atleta:
        i dettagli sono nella{' '}
        <Link href="/it/coaches">pagina per gli allenatori</Link>, e{' '}
        <Link href="/it/compare/coach-pricing">
          quanto costano altri software di coaching per lo stesso gruppo
        </Link>
        .
      </p>
    </div>
  );
}
