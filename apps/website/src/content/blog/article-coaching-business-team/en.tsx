import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentEn() {
  return (
    <div>
      <p>
        A coaching business with eight coaches is not eight coaches. Athletes
        change coach, someone covers during the holidays, a head coach checks
        the plans, and the athlete signs up on your website, not on a software
        vendor's. Most coaching software is built for one coach and their
        athletes, then sold seat by seat. Here is what to check when you choose
        one for a team.
      </p>
      <h2>Do you need an organisation at all?</h2>
      <p>
        If each coach keeps their own athletes, their own prices and their own
        name, you do not: each coach takes their own Coach plan, and that is
        cheaper. A running or triathlon club that shares sessions between
        members has its own Club plan. An organisation is for a team whose
        coaches share athletes, a brand and a billing.
      </p>
      <h2>1. Roles that match how you work</h2>
      <p>
        Owners, admins, coaches and assistants are not the same job. Check that
        a coach can follow any athlete of the business, that an assistant sees
        only the athletes of their groups, and that moving an athlete to another
        coach keeps their whole history.
      </p>
      <h2>2. A price by athletes, not by coach</h2>
      <p>
        Per-seat pricing punishes you for hiring. Look for a price set by the
        number of athletes, with coaches and assistants at no extra cost, so
        that adding a part-time coach in spring does not change the invoice. And
        your athletes should not need a subscription of their own to get their
        sessions on their watch.
      </p>
      <h2>3. Your brand, and your billing</h2>
      <p>
        Your athletes buy your coaching, not a tool. Ask whether they can open
        the platform at your address, under your name and colours, and whether a
        paid sign-up on your website can open their account and link them to
        their coach. On OpenAthlete, the billing link runs on the documented API
        our own apps use; your own brand is not built yet and is planned with
        the first organisations during setup. Ask every vendor the same
        question: what runs today, and what is a promise?
      </p>
      <h2>4. Where the data lives, and how it leaves</h2>
      <p>
        You hold health data on dozens of people. Know where the servers are
        (OpenAthlete runs at OVHcloud in France, with encrypted backups at
        another provider), read the data processing terms, and check that the
        whole business can export its data in one file. A tool you cannot leave
        is a tool that can raise its prices.
      </p>
      <h2>5. A move that does not stop the training</h2>
      <p>
        The hard part of switching is not the new tool, it is the old data.
        History imports from TrainingPeaks, intervals.icu, Strava and Garmin;
        workout libraries from intervals.icu and workout files. For a whole
        team, ask for help with the exports and the invitation list.{' '}
        <Link href="/blog/migrate-coaching-team-in-a-weekend">
          How one coach moved 20 athletes in a weekend
        </Link>
        .
      </p>
      <h2>Try it with two coaches first</h2>
      <p>
        Do not move the whole business at once. Start with a{' '}
        {ORGANISATION_PILOT.days}-day pilot with {ORGANISATION_PILOT.coaches}{' '}
        coaches and their athletes, then decide with real weeks behind you.
        Public prices, what runs today and what is planned are on the{' '}
        <Link href="/organisations">Organisations page</Link>.
      </p>
    </div>
  );
}
