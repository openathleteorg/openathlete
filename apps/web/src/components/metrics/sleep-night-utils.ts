import type {
  SleepNightDto,
  SleepNightSummary,
  SleepStage,
} from '@openathlete/shared';

/** The night's stage totals worth showing, in the legend's order. Stages the
 *  device did not record are dropped — a missing measurement is never a zero.
 *  Garmin gives no share for the awake time, so it stays null. */
export function summaryStageRows(summary: SleepNightSummary) {
  const rows: {
    stage: SleepStage;
    seconds: number | null;
    percentage: number | null;
  }[] = [
    {
      stage: 'DEEP',
      seconds: summary.deepSeconds,
      percentage: summary.deepPercentage,
    },
    {
      stage: 'LIGHT',
      seconds: summary.lightSeconds,
      percentage: summary.lightPercentage,
    },
    {
      stage: 'REM',
      seconds: summary.remSeconds,
      percentage: summary.remPercentage,
    },
    { stage: 'AWAKE', seconds: summary.awakeSeconds, percentage: null },
  ];
  return rows.filter(
    (
      row,
    ): row is {
      stage: SleepStage;
      seconds: number;
      percentage: number | null;
    } => row.seconds !== null,
  );
}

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
