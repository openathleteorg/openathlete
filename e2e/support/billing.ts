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

/**
 * Makes a test account a running Supporter, or free again. Payments go
 * through Stripe or the App Store, which the E2E stack only mocks, so the
 * subscription is written in the stack's database. `once` is a one-time
 * payment made 20 days ago, which ends in `endsInDays` (negative: ended,
 * with the status not settled yet).
 */
export function setPlan(
  email: string,
  plan: 'free' | 'supporter' | 'once',
  { endsInDays = 345 }: { endsInDays?: number } = {},
): void {
  const paid = plan !== 'free';
  const once = plan === 'once';
  const sql = `
    INSERT INTO subscription (user_id, plan, status, provider, billing_interval,
      amount_cents, current_period_start, current_period_end, updated_at)
    SELECT user_id, '${paid ? 'SUPPORTER' : 'FREE'}', 'active',
      ${paid ? "'stripe'" : 'NULL'},
      ${once ? "'once'" : paid ? "'month'" : 'NULL'},
      ${once ? 5000 : paid ? 800 : 'NULL'},
      ${once ? "now() - interval '20 days'" : 'NULL'},
      ${
        once
          ? `now() + interval '${Math.trunc(endsInDays)} days'`
          : paid
            ? "now() + interval '30 days'"
            : 'NULL'
      }, now()
    FROM "user" WHERE email = '${email.replace(/'/g, "''")}'
    ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan,
      status = EXCLUDED.status, provider = EXCLUDED.provider,
      billing_interval = EXCLUDED.billing_interval,
      amount_cents = EXCLUDED.amount_cents,
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end, updated_at = now();`;
  runSql(sql);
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
