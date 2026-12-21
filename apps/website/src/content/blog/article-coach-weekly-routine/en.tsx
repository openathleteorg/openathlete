import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentEn() {
  const p = supporterPriceVars('en');
  return (
    <div>
      <p>
        With five athletes, you can open every calendar every day. With twenty,
        that habit eats your evenings, and the athlete who needed you on Tuesday
        still waits until Friday. The fix is not working more: it is a fixed
        routine, where the tool tells you who to look at and you spend your time
        on them.
      </p>
      <h2>Monday morning: who needs you?</h2>
      <p>
        Start with the team overview, not with the calendars. One table shows
        each athlete's sessions done against planned, volume, compliance, and
        fitness, fatigue and form. Above it, a short list of what deserves a
        look today: pain reported after a session, with where and how bad; no
        activity for several days; messages you have not read.
      </p>
      <p>
        Add alerts on the metrics you care about, such as a resting heart rate
        that climbs. Then open only the athletes on that list. Most Mondays, it
        is three or four people out of twenty.
      </p>
      <h2>Ask, instead of guessing</h2>
      <p>
        Numbers say what happened, not how it felt. A short questionnaire sent
        every week (fatigue, sleep, stress, how the week went) catches what a
        watch never records: a new job, a sick child, a knee that hurts going
        downhill. Build it once from a template, send it every week from their
        calendar, and read the answers next to the training.{' '}
        <Link href="/features/athlete-questionnaires">
          How athlete questionnaires work
        </Link>
        .
      </p>
      <h2>Read nine days in thirty seconds</h2>
      <p>
        When you open an athlete you have not looked at for a while, ask for a
        digest: what went well, what needs you, what you could do. It reads
        their sessions, their answers and their comments since your last look.
        Under a comment, you can get a drafted reply that starts from their
        words. You edit it and send it: nothing is ever sent for you. These
        coach helpers come with the Coach plans;{' '}
        <Link href="/features/ai-coach">what they read and never do</Link>.
      </p>
      <h2>Plan once for several athletes</h2>
      <p>
        Twenty athletes rarely need twenty different weeks. Write a session or a
        week once, in percentages of threshold, VMA or FTP, then copy it to
        several athletes: each gets it in their own zones, and you see who lacks
        a threshold before it lands. If you write your weeks in a note or a
        spreadsheet, paste the text or a screenshot onto the calendar and check
        the sessions it builds.
      </p>
      <p>
        The sessions go to the athletes' Garmin, COROS or Suunto watches. You
        stop answering "what pace was that again?" on Saturday morning.
      </p>
      <h2>Friday: close the loop</h2>
      <p>
        Fifteen minutes on Friday: reply to the session comments still open,
        keep as a coach note what an athlete said in passing, and check that
        next week is planned for everyone. On Monday, the overview starts again
        from a clean list.
      </p>
      <h2>What it costs</h2>
      <p>
        Your athletes pay nothing. You coach {p.free} athletes for free. Coach
        costs {p.coachYear} a year for up to {p.coach} athletes, Coach Pro{' '}
        {p.coachProYear} a year with no athlete limit, and the first Coach plan
        charges nothing for {p.days} days. A fixed price, never per athlete:
        details on the <Link href="/coaches">coaches page</Link>, and{' '}
        <Link href="/compare/coach-pricing">
          what other coaching software costs for the same roster
        </Link>
        .
      </p>
    </div>
  );
}
