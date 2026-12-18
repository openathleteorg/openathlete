import type { SleepNightDto } from '@openathlete/shared';

/** HH:mm on the clock of the night's bedtime, wherever the viewer is */
export function nightClock(iso: string, utcOffsetMinutes: number) {
  return new Date(new Date(iso).getTime() + utcOffsetMinutes * 60_000)
    .toISOString()
    .slice(11, 16);
}

/** Offsets of the full local hours of the night, for the axis */
export function hourTicks(night: SleepNightDto) {
  const start = new Date(night.startAt).getTime() / 1000;
  const length = new Date(night.endAt).getTime() / 1000 - start;
  const local = start + night.utcOffsetMinutes * 60;
  const ticks: number[] = [];
  for (let offset = 3600 - (local % 3600); offset <= length; offset += 3600)
    ticks.push(offset);
  return ticks;
}
