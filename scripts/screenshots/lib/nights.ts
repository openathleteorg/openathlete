/**
 * Camille's last week of nights as her Garmin would send them: sleep stages
 * in 90-minute cycles and heart rate every 15 seconds, stored through the
 * API's own helper so the minimum and averages match what the app computes.
 */
import type { PrismaClient } from '../../../libs/database/generated/client';
import { buildSleepNight, type TimedStage, type TimedValue } from '../../../apps/api/src/modules/core/helpers/sleep-night';

import { addDays, at, isoDay } from './dates';
import { Random } from './random';

type Stage = TimedStage[2];

function night(rng: Random, wakeDay: Date, sleepHours: number, restless: boolean) {
  const bedMinutes = restless ? 25 * 60 + 20 : 22 * 60 + 50 + rng.int(-20, 25);
  const startAt = at(addDays(wakeDay, -1), 0, bedMinutes);
  const start = startAt.getTime() / 1000;
  const total = (sleepHours * 60 + (restless ? 45 : 20)) * 60;

  // Cycles: deep sleep early in the night, REM longer towards the morning
  const stages: TimedStage[] = [];
  let t = start;
  const push = (minutes: number, stage: Stage) => {
    const end = Math.min(start + total, t + minutes * 60);
    if (end > t) stages.push([t, end, stage]);
    t = end;
  };
  push(rng.range(8, 15), 'LIGHT');
  for (let cycle = 0; t < start + total; cycle++) {
    push(rng.range(15, 25), 'LIGHT');
    push(Math.max(5, rng.range(45, 60) - cycle * 12), 'DEEP');
    push(rng.range(10, 20), 'LIGHT');
    push(rng.range(8, 14) + cycle * 6, 'REM');
    if (restless || rng.chance(0.35)) push(rng.range(2, restless ? 12 : 5), 'AWAKE');
  }

  // Heart rate settles to its low about a third into the night, then climbs
  const low = restless ? 53 : rng.range(44, 47);
  const heartRate: TimedValue[] = [];
  const stageAt = (time: number) => stages.find(([from, to]) => time >= from && time < to)?.[2] ?? 'LIGHT';
  for (let time = start; time < start + total; time += 15) {
    const x = (time - start) / total;
    const base = x < 0.35 ? low + 13 * Math.exp(-x * 9) : low + 9 * (x - 0.35);
    const offset = { DEEP: -1.5, LIGHT: 0, REM: 3 + rng.normal(0, 2.5), AWAKE: 9 }[stageAt(time)];
    heartRate.push([time, Math.round(base + offset + rng.normal(0, 1.4))]);
  }

  const endAt = new Date((start + total) * 1000);
  const offsetMinutes = Math.round((at(wakeDay, 12).getTime() - new Date(`${isoDay(wakeDay)}T12:00:00Z`).getTime()) / -60_000);
  return { startAt, endAt, utcOffsetMinutes: offsetMinutes, ...buildSleepNight({ startAt, endAt, heartRate, stages }) };
}

/** Nights of the last week; last night is the short one of her story */
export async function seedCamilleNights(db: PrismaClient, athleteId: number, today: Date, sleepByDay: Map<string, number>) {
  const rng = new Random(11);
  for (let i = 6; i >= 0; i--) {
    const day = addDays(today, -i);
    const sleep = sleepByDay.get(isoDay(day)) ?? 7.4;
    const { heartRate, stages, hrv, ...rest } = night(rng, day, sleep, i === 0);
    await db.sleepNight.create({
      data: { athleteId, date: day, source: 'GARMIN', ...rest, heartRate: heartRate ?? undefined, stages: stages ?? undefined, hrv: hrv ?? undefined },
    });
  }
}
