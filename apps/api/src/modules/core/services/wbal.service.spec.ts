import { METRIC_TYPE } from '@openathlete/shared';

import { WbalService } from './wbal.service';

const ATHLETE = 42;

const CP = METRIC_TYPE.CRITICAL_POWER_CYCLING;
const WP = METRIC_TYPE.W_PRIME_CYCLING;

interface MetricRow {
  athleteId: number;
  type: METRIC_TYPE;
  date: Date;
  value: number;
}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/**
 * In-memory AthleteMetric table honouring the `date: { lte }` + latest-first
 * semantics the service queries with (review point 3): a value entered after
 * the event date must not be visible for that event.
 */
function fakePrisma(rows: MetricRow[]) {
  return {
    athleteMetric: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: {
            athleteId: number;
            type: METRIC_TYPE;
            date: { lte: Date };
          };
        }) => {
          const candidates = rows
            .filter(
              (row) =>
                row.athleteId === where.athleteId &&
                row.type === where.type &&
                row.date.getTime() <= where.date.lte.getTime(),
            )
            .sort((a, b) => b.date.getTime() - a.date.getTime());
          const latest = candidates[0];
          return latest === undefined ? null : { value: latest.value };
        },
      ),
    },
  };
}

const service = (rows: MetricRow[]) =>
  new WbalService(fakePrisma(rows) as never);

describe('WbalService.getParameters', () => {
  it('returns both entered values when both are present', async () => {
    const svc = service([
      { athleteId: ATHLETE, type: CP, date: day('2026-12-21'), value: 267.43 },
      // W' is stored in kJ (review non-blocking 2); the service converts to J.
      { athleteId: ATHLETE, type: WP, date: day('2026-12-21'), value: 22.5 },
    ]);
    await expect(
      svc.getParameters(ATHLETE, day('2026-12-24')),
    ).resolves.toEqual({ cp: 267.43, wPrime: 22500 });
  });

  it('returns null when one value is missing (no channel, no loose fit)', async () => {
    const svc = service([
      { athleteId: ATHLETE, type: CP, date: day('2026-12-21'), value: 267.43 },
      // W' never entered — review point 2: no auto-estimation fallback.
    ]);
    await expect(
      svc.getParameters(ATHLETE, day('2026-12-24')),
    ).resolves.toBeNull();
  });

  it('treats a non-positive value as missing', async () => {
    const svc = service([
      { athleteId: ATHLETE, type: CP, date: day('2026-12-21'), value: 0 },
      { athleteId: ATHLETE, type: WP, date: day('2026-12-21'), value: 22.5 },
    ]);
    await expect(
      svc.getParameters(ATHLETE, day('2026-12-24')),
    ).resolves.toBeNull();
  });

  it('uses the values as of the event date, not the newest ever entered', async () => {
    const svc = service([
      { athleteId: ATHLETE, type: CP, date: day('2026-01-01'), value: 250 },
      { athleteId: ATHLETE, type: CP, date: day('2026-12-21'), value: 267.43 },
      { athleteId: ATHLETE, type: WP, date: day('2026-01-01'), value: 20 },
      { athleteId: ATHLETE, type: WP, date: day('2026-12-21'), value: 22.5 },
    ]);
    // A ride last June ran on the parameters in effect then (review point 3),
    // so a CP entered in December does not redraw it, and a ride after the
    // update uses the new values. Stored in kJ, returned in joules.
    await expect(
      svc.getParameters(ATHLETE, day('2026-06-01')),
    ).resolves.toEqual({ cp: 250, wPrime: 20000 });
    await expect(
      svc.getParameters(ATHLETE, day('2026-12-24')),
    ).resolves.toEqual({ cp: 267.43, wPrime: 22500 });
  });

  it('returns null for a ride before any value was entered', async () => {
    const svc = service([
      { athleteId: ATHLETE, type: CP, date: day('2026-12-21'), value: 267.43 },
      { athleteId: ATHLETE, type: WP, date: day('2026-12-21'), value: 22433.5 },
    ]);
    await expect(
      svc.getParameters(ATHLETE, day('2026-06-01')),
    ).resolves.toBeNull();
  });
});
