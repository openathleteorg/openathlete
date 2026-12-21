import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentEn() {
  const p = supporterPriceVars('en');
  return (
    <div>
      <p>
        Tuesday, 7 pm, the track. Thirty runners, VMAs from 12 to 18 km/h, and
        one session on the board: 10 × 400 m. For half of them it is too fast,
        for the other half too easy, and the coach spends the warm-up shouting
        times. Here is how to give everyone the right session without writing
        thirty.
      </p>
      <h2>One session, in % of VMA</h2>
      <p>
        Write the session once, as a percentage of VMA: 10 × 400 m at 95 %, one
        minute of recovery. The percentage is the same for everyone; the time on
        each 400 m is not. A runner at 15 km/h covers 400 m at 95 % in about
        1:41, a runner at 13 km/h in about 1:57, a runner at 17 km/h in about
        1:29.
      </p>
      <p>
        If your members' VMAs are not known yet, start with a test: a 6-minute
        run flat out, the half-Cooper, is enough.{' '}
        <Link href="/learn/vma">What VMA is and how to test it</Link>.
      </p>
      <h2>Groups by VMA, not by age</h2>
      <p>
        Split the club into three or four groups of close VMA: under 13.5, 13.5
        to 15.5, 15.5 and above, for example. Inside a group, the gap is small
        enough to run together, and the coach gives one time per group instead
        of one per runner.
      </p>
      <p>
        The <Link href="/tools/vma-pace-table">VMA pace table</Link> gives the
        times for 100 m to 1,000 m and the distance for 30 seconds and one
        minute, from 80 % to 110 %. Type your group's VMAs, separated by commas,
        and print the table for the track.
      </p>
      <h2>Keep the groups together: run on time, not distance</h2>
      <p>
        The trouble with 400 m reps is that the fast group finishes first and
        waits. Swap the distance for a time: 10 × 1:30 at 100 % of VMA. Each
        runner stops at their own cone: about 325 m at 13 km/h, 375 m at 15 and
        425 m at 17. Everybody starts and recovers together, and the session
        stays a group session.
      </p>
      <p>
        The same goes for 30/30: at 100 % of VMA, a runner at 15 km/h covers 125
        m in 30 seconds, one at 13 about 108 m, one at 17 about 142 m. Three
        cones, one whistle.
      </p>
      <h2>On every runner's watch</h2>
      <p>
        In a club space on OpenAthlete, the coach plans the session for a whole
        group in one go. Each runner gets it with their own VMA, so the pace on
        the watch is theirs, on Garmin, COROS or Suunto. A runner without a VMA
        shows up before the session lands, and the coach is told when a missing
        target blocks it.
      </p>
      <p>
        Make it a weekly club session: Tuesday track lands in the group's
        calendars four weeks ahead, runners say whether they come, and the coach
        sees the count. One message reaches the whole group when the session
        moves.
      </p>
      <h2>What it costs a club</h2>
      <p>
        Creating a club is free up to {p.clubAthletes} athletes and{' '}
        {p.clubStaff} coaches, and members join for free. Beyond, the Club plan
        is {p.clubYear} a year for the whole club, never per member. Details on
        the <Link href="/clubs">clubs page</Link>.
      </p>
    </div>
  );
}
