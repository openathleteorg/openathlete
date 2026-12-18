import { execFileSync } from 'node:child_process';
import path from 'node:path';

const COMPOSE_FILE = path.join(import.meta.dirname, '../docker-compose.yml');

/** Runs SQL in the stack's database */
function runSql(sql: string): void {
  execFileSync(
    'docker',
    [
      'compose',
      '-f',
      COMPOSE_FILE,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'oa',
      '-d',
      'oa',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    { stdio: 'pipe' },
  );
}

const quoted = (value: string) => `'${value.replace(/'/g, "''")}'`;

const PLANS = {
  free: 'FREE',
  supporter: 'SUPPORTER',
  once: 'SUPPORTER',
  coach: 'COACH',
  'coach-pro': 'COACH_PRO',
} as const;

/**
 * Puts a test account on a running plan, or back on the free one. Payments
 * go through Stripe or the stores, which the E2E stack only mocks, so the
 * subscription is written in the stack's database. `once` is a one-time
 * payment made 20 days ago, which ends in `endsInDays` (negative: ended,
 * with the status not settled yet). `legacyCoaching` is a subscription
 * from before the Coach plans: it keeps unlimited athletes and the coach
 * tools, which a Supporter subscribing today does not have.
 */
export function setPlan(
  email: string,
  plan: keyof typeof PLANS,
  {
    endsInDays = 345,
    legacyCoaching = false,
  }: { endsInDays?: number; legacyCoaching?: boolean } = {},
): void {
  const paid = plan !== 'free';
  const once = plan === 'once';
  const amount = {
    free: 'NULL',
    supporter: 800,
    once: 5000,
    coach: 1200,
    'coach-pro': 2900,
  }[plan];
  const sql = `
    INSERT INTO subscription (user_id, plan, status, provider, billing_interval,
      amount_cents, current_period_start, current_period_end, legacy_coaching,
      stripe_customer_id, updated_at)
    SELECT user_id, '${PLANS[plan]}', 'active',
      ${paid ? "'stripe'" : 'NULL'},
      ${once ? "'once'" : paid ? "'month'" : 'NULL'},
      ${amount},
      ${once ? "now() - interval '20 days'" : 'NULL'},
      ${
        once
          ? `now() + interval '${Math.trunc(endsInDays)} days'`
          : paid
            ? "now() + interval '30 days'"
            : 'NULL'
      }, ${paid && legacyCoaching},
      -- Paid through Stripe: the account has its Stripe customer
      ${paid ? "'cus_e2e_' || user_id" : 'NULL'}, now()
    FROM "user" WHERE email = ${quoted(email)}
    ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan,
      status = EXCLUDED.status, provider = EXCLUDED.provider,
      billing_interval = EXCLUDED.billing_interval,
      amount_cents = EXCLUDED.amount_cents,
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end,
      legacy_coaching = EXCLUDED.legacy_coaching,
      stripe_customer_id = EXCLUDED.stripe_customer_id, updated_at = now();`;
  runSql(sql);
}

/**
 * Gives a test account a Coach trial that started 30 days before its end:
 * `endsInDays` from now (negative: over). `seen` false is a trial that
 * started on its own, which the app still has to announce.
 */
export function setCoachTrial(
  email: string,
  { endsInDays, seen = true }: { endsInDays: number; seen?: boolean },
): void {
  const end = `now() + interval '${Math.trunc(endsInDays)} days'`;
  runSql(`
    INSERT INTO subscription (user_id, plan, status, coach_trial_ends_at,
      coach_trial_used_at, coach_trial_seen_at, updated_at)
    SELECT user_id, 'FREE', 'active', ${end}, ${end} - interval '30 days',
      ${seen ? 'now()' : 'NULL'}, now()
    FROM "user" WHERE email = ${quoted(email)}
    ON CONFLICT (user_id) DO UPDATE SET
      coach_trial_ends_at = EXCLUDED.coach_trial_ends_at,
      coach_trial_used_at = EXCLUDED.coach_trial_used_at,
      coach_trial_seen_at = EXCLUDED.coach_trial_seen_at, updated_at = now();`);
}

/**
 * Puts a club on the Club plan, or takes it off (`null`). Paid online by
 * default, as Stripe's webhook would save it; `online: false` is a plan
 * granted by hand after a bank transfer.
 */
export function setClubPlan(
  clubId: number,
  plan: {
    endsInDays: number;
    online?: boolean;
    cancelAtPeriodEnd?: boolean;
    /** Organisation at this tier, instead of the Club plan */
    organisationAthletes?: number;
  } | null,
): void {
  const id = Math.trunc(clubId);
  if (!plan) {
    runSql(`DELETE FROM club_subscription WHERE club_id = ${id};`);
    return;
  }
  const online = plan.online ?? true;
  const tier = plan.organisationAthletes;
  runSql(`
    INSERT INTO club_subscription (club_id, status, current_period_end,
      cancel_at_period_end, stripe_customer_id, stripe_subscription_id,
      offer, athlete_limit, updated_at)
    VALUES (${id}, 'active', now() + interval '${Math.trunc(plan.endsInDays)} days',
      ${plan.cancelAtPeriodEnd ? 'true' : 'false'},
      ${online ? quoted(`cus_e2e_club_${id}`) : 'NULL'},
      ${online ? quoted(`sub_e2e_club_${id}`) : 'NULL'},
      ${tier ? "'ORGANISATION'" : "'CLUB'"}, ${tier ? Math.trunc(tier) : 'NULL'},
      now())
    ON CONFLICT (club_id) DO UPDATE SET
      status = EXCLUDED.status,
      current_period_end = EXCLUDED.current_period_end,
      cancel_at_period_end = EXCLUDED.cancel_at_period_end,
      stripe_customer_id = EXCLUDED.stripe_customer_id,
      stripe_subscription_id = EXCLUDED.stripe_subscription_id,
      offer = EXCLUDED.offer,
      athlete_limit = EXCLUDED.athlete_limit,
      updated_at = now();`);
}

/**
 * Fills a club with `count` athletes made for it, straight in the stack's
 * database: what dozens of sign-ups through the join link would do.
 */
export function addClubAthletes(clubId: number, count: number): void {
  const id = Math.trunc(clubId);
  runSql(`
    WITH made AS (
      INSERT INTO "user" (email, password, first_name, last_name, roles, updated_at)
      SELECT 'e2e-club-' || ${id} || '-' || i || '-' || floor(random() * 1e9)::bigint || '@example.com',
        'x', 'Member', i::text, ARRAY['ATHLETE']::"user_role"[], now()
      FROM generate_series(1, ${Math.trunc(count)}) i
      RETURNING user_id
    )
    INSERT INTO club_member (club_id, user_id, role, updated_at)
    SELECT ${id}, user_id, 'ATHLETE', now() FROM made;`);
}

/** Puts a test account in a club as an athlete, as its athlete link would */
export function joinClubAsAthlete(clubId: number, email: string): void {
  runSql(
    `INSERT INTO club_member (club_id, user_id, role, updated_at)
     SELECT ${Math.trunc(clubId)}, user_id, 'ATHLETE', now() FROM "user"
     WHERE email = ${quoted(email)};`,
  );
}

/**
 * Makes a test account as old as one created `days` ago: what is kept for
 * accounts that know the app is not for one created by the test itself.
 */
export function setAccountAge(email: string, days: number): void {
  runSql(
    `UPDATE "user" SET created_at = now() - interval '${Math.trunc(days)} days'
     WHERE email = ${quoted(email)};`,
  );
}
