import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentIt() {
  const p = supporterPriceVars('it');
  return (
    <div>
      <p>
        Martedì, ore 19, in pista. Trenta podisti, VAM da 12 a 18 km/h, e una
        sola seduta sulla lavagna: 10 × 400 m. Per metà di loro è troppo veloce,
        per l'altra metà troppo facile, e l'allenatore passa il riscaldamento a
        urlare tempi. Ecco come dare a ognuno la seduta giusta senza scriverne
        trenta.
      </p>
      <h2>Una seduta, in % di VAM</h2>
      <p>
        Scrivi la seduta una volta, in percentuale della VAM: 10 × 400 m al 95%,
        un minuto di recupero. La percentuale è la stessa per tutti; il tempo su
        ogni 400 m no. Un podista a 15 km/h corre i 400 m al 95% in circa 1:41,
        uno a 13 km/h in circa 1:57, uno a 17 km/h in circa 1:29.
      </p>
      <p>
        Se non conosci ancora la VAM dei tuoi atleti, parti da un test: bastano
        6 minuti di corsa al massimo, il mezzo Cooper.{' '}
        <Link href="/it/learn/vma">Cos'è la VAM e come misurarla</Link>.
      </p>
      <h2>Gruppi per VAM, non per età</h2>
      <p>
        Dividi il club in tre o quattro gruppi di VAM vicina: sotto 13,5, da
        13,5 a 15,5, da 15,5 in su, per esempio. All'interno di un gruppo lo
        scarto è abbastanza piccolo da correre insieme, e l'allenatore dà un
        tempo per gruppo invece di uno per podista.
      </p>
      <p>
        La{' '}
        <Link href="/it/tools/vma-pace-table">tabella delle andature VAM</Link>{' '}
        dà i tempi da 100 m a 1.000 m e la distanza in 30 secondi e in un
        minuto, dall'80% al 110%. Inserisci le VAM del tuo gruppo, separate da
        virgole, e stampa la tabella per la pista.
      </p>
      <h2>Tenere uniti i gruppi: correre a tempo, non a distanza</h2>
      <p>
        Il problema delle ripetute da 400 m è che il gruppo veloce finisce per
        primo e aspetta. Sostituisci la distanza con un tempo: 10 × 1:30 al 100%
        della VAM. Ogni podista si ferma al proprio cono: circa 325 m a 13 km/h,
        375 m a 15 e 425 m a 17. Tutti partono e recuperano insieme, e la seduta
        resta una seduta di gruppo.
      </p>
      <p>
        Lo stesso vale per il 30/30: al 100% della VAM, un podista a 15 km/h
        copre 125 m in 30 secondi, uno a 13 circa 108 m, uno a 17 circa 142 m.
        Tre coni, un fischietto.
      </p>
      <h2>Sull'orologio di ogni podista</h2>
      <p>
        In uno spazio club su OpenAthlete, l'allenatore pianifica la seduta per
        un intero gruppo in una volta sola. Ogni podista la riceve con la
        propria VAM, quindi l'andatura sull'orologio è la sua, su Garmin, COROS
        o Suunto. Un podista senza VAM compare prima che la seduta arrivi, e
        l'allenatore viene avvisato quando un obiettivo mancante la blocca.
      </p>
      <p>
        Rendila una seduta settimanale del club: la pista del martedì arriva nei
        calendari del gruppo con quattro settimane di anticipo, i podisti dicono
        se vengono e l'allenatore vede quanti sono. Un solo messaggio raggiunge
        tutto il gruppo quando la seduta si sposta.
      </p>
      <h2>Quanto costa a un club</h2>
      <p>
        Creare un club è gratuito fino a {p.clubAthletes} atleti e {p.clubStaff}{' '}
        allenatori, e i membri entrano gratis. Oltre, il piano Club costa{' '}
        {p.clubYear} all'anno per tutto il club, mai per membro. I dettagli sono
        nella <Link href="/it/clubs">pagina per le società</Link>.
      </p>
    </div>
  );
}
