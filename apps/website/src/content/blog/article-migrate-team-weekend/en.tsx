import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentEn() {
  const p = articlePrices('en');
  return (
    <div>
      <p>
        Moving 20 athletes to a new tool is scary for one simple reason: nobody
        should miss a session. Here is a two-day plan, based on what
        OpenAthlete's import really does, with what takes time and what does
        not.
      </p>
      <h2>Before you start: cut nothing off</h2>
      <p>
        Keep your old tool open until Sunday night. On TrainingPeaks, bulk
        export is a Premium feature: export before your subscription ends. Your
        athletes keep training during the move, and a newer export imported
        later creates nothing twice.
      </p>
      <h2>Saturday morning: your library</h2>
      <p>
        Create your coach account, for free, then open Settings &gt; Connectors
        &gt; Import from another platform. Import into your library only first:
        your structured workouts land there with their targets, sorted into
        folders.
      </p>
      <p>
        From TrainingPeaks, drop the workouts exported as .zwo, .fit, .erg or
        .mrc. From intervals.icu, an API key is enough. Nolio and Final Surge
        export one session at a time: start with the twenty you reuse most.
        Details per platform:{' '}
        <Link href="/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/switch/nolio">Nolio</Link>,{' '}
        <Link href="/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Saturday afternoon: the invitations</h2>
      <p>
        Paste your list of addresses, or share your join link. An athlete
        without an account gets a sign-up link; one who already has an account
        accepts in one click. Tell them two things: they pay nothing, and they
        keep their history.
      </p>
      <h2>Saturday evening: the watches</h2>
      <p>
        Each athlete connects their watch and Strava. Strava brings the whole
        history, Garmin and Suunto the last 30 days. COROS sends the whole
        history too, but 50 files a day: a few years take several days to
        arrive. Records and training load are rebuilt from there.
      </p>
      <h2>Sunday: the calendars</h2>
      <p>
        From TrainingPeaks, it is one export per athlete, about ten minutes
        each: allow three to four hours for twenty athletes. Choose the athlete
        when you import. Their planned sessions, past and upcoming, land on the
        same days, with comments. Each import shows a preview before creating
        anything, and undoes in one click.
      </p>
      <p>
        From intervals.icu, one id per athlete. From Nolio or Final Surge there
        is no calendar to import: plan the coming week from your library,
        dragging sessions onto each athlete's calendar.
      </p>
      <p>
        On Sunday night, check a Monday session on a watch: planned sessions go
        to Garmin, COROS and Suunto. Athletes on Polar follow your sessions in
        their calendar.
      </p>
      <h2>What it costs</h2>
      <p>
        Your athletes pay nothing. For you, {p.free} athletes are free. At the
        sixth, Coach starts on its own for {p.days} days, with no card, up to{' '}
        {p.coach} athletes. For twenty, you need Coach Pro: {p.coachProYear} a
        year, with no athlete limit. Take it before inviting the sixteenth. It
        is a fixed price, never per athlete. Prices checked on 11 December 2026;
        details on the <Link href="/coaches">coaches page</Link>.
      </p>
      <h2>Not alone with the move</h2>
      <p>
        An export that won't cooperate, a whole team to bring over?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Move with us
        </TrackedLink>
        . You send your export; we prepare your library and the invitations.
      </p>
    </div>
  );
}
