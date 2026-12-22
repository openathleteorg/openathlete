import {
  type GarminMetricRecord,
  mapGarminDailies,
  mapGarminHrv,
  mapGarminSleeps,
  mapGarminUserMetrics,
} from '../../providers-sync/mapping/garmin-health.mapper';
import { type UploadedFile, extensionOf } from '../archive';
import {
  type BundleMetric,
  type MigrationBundle,
  emptyBundle,
} from '../bundle';
import { activityFormatOf, bundleActivity } from '../formats/activity-files';
import { FIT_FILE_TYPE, fitFileType } from '../formats/fit-file-type';

/**
 * A Garmin Connect data export (Account Management Center, Data
 * Management, Export Your Data): zips inside a zip, under DI_CONNECT.
 *
 * - DI-Connect-Uploaded-Files holds every file the devices uploaded: the
 *   activities, and far more monitoring, sleep and settings FIT files,
 *   told apart by their file_id type;
 * - the daily summaries, sleep, overnight HRV and VO2max (JSON) become
 *   metrics, through the mappers of the Garmin sync so that both give the
 *   same values;
 * - the rest (device backups, inReach maps, hydration, scores, profile,
 *   golf...) is known and left out. A file outside such an export is
 *   listed as unreadable, which keeps the archive for a maintainer.
 */
export function readGarmin(files: Iterable<UploadedFile>): MigrationBundle {
  const bundle = emptyBundle();
  const metrics = new Map<string, BundleMetric>();
  const others: string[] = [];
  let garminExport = false;

  for (const file of files) {
    // The export, or one of its folders sent alone (DI-Connect-Wellness...)
    if (/(^|\/)(DI_CONNECT|DI-Connect-[^/]+)\//.test(file.path))
      garminExport = true;
    const format = activityFormatOf(file.path);
    if (format === 'FIT') {
      const type = fitFileType(file.bytes);
      if (type === FIT_FILE_TYPE.ACTIVITY) {
        bundle.activities.push(bundleActivity(file, format));
      } else if (type === null) {
        bundle.unreadable.push({ file: file.path, reason: 'unsupported_type' });
      }
      // Other types are the devices' own data (monitoring, sleep, settings)
    } else if (format) {
      // inReach map data (waypoints, routes) are plans, not recordings
      if (!/(^|\/)INREACH\//.test(file.path)) {
        bundle.activities.push(bundleActivity(file, format));
      }
    } else if (extensionOf(file.path) === 'json') {
      const read = readWellness(file);
      if (read === null) others.push(file.path);
      for (const record of read ?? []) {
        const date = record.date.toISOString().slice(0, 10);
        // Several values for a day: the last one, as the export orders them
        metrics.set(`${record.type}:${date}`, {
          type: record.type,
          date,
          value: record.value,
        });
      }
    } else {
      others.push(file.path);
    }
  }

  bundle.metrics.push(...metrics.values());
  if (!garminExport) {
    for (const path of others) {
      bundle.unreadable.push({ file: path, reason: 'unsupported_type' });
    }
  }
  return bundle;
}

/** The metrics of a wellness file, or null when it holds none we read */
function readWellness(file: UploadedFile): GarminMetricRecord[] | null {
  const name = file.path.split('/').pop() ?? '';
  const kind = /^UDSFile_/.test(name)
    ? 'daily'
    : /_sleepData\.json$/.test(name)
      ? 'sleep'
      : /_healthStatusData\.json$/.test(name)
        ? 'health'
        : /^MetricsMaxMetData_/.test(name)
          ? 'vo2max'
          : null;
  if (!kind) return null;
  let rows: unknown;
  try {
    rows = JSON.parse(file.bytes.toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  switch (kind) {
    case 'daily':
      return mapGarminDailies((rows as GarminExportDaily[]).map(daily));
    case 'sleep':
      return mapGarminSleeps((rows as GarminExportSleep[]).map(sleep));
    case 'health':
      return mapGarminHrv(
        (rows as GarminExportHealth[]).map((row) => ({
          summaryId: '',
          calendarDate: row.calendarDate,
          lastNightAvg: row.metrics?.find((m) => m.type === 'HRV')?.value,
        })),
      );
    case 'vo2max':
      return mapGarminUserMetrics(
        (rows as GarminExportMaxMet[]).map((row) => ({
          summaryId: '',
          calendarDate: row.calendarDate,
          // shortcut: rows without a sport taken as the running VO2max,
          // which Garmin shows by default; revisit if cyclists' look off
          ...(row.sport === 'CYCLING' || row.maxMetCategory === 'CYCLING'
            ? { vo2MaxCycling: row.vo2MaxValue }
            : row.sport && row.sport !== 'RUNNING'
              ? {}
              : { vo2Max: row.vo2MaxValue }),
        })),
      );
  }
}

/** Garmin writes 0 or nothing for a day the watch was not worn */
const positive = (value?: number | null) =>
  value && value > 0 ? value : undefined;

function daily(row: GarminExportDaily) {
  return {
    summaryId: '',
    calendarDate: row.calendarDate,
    steps: row.totalSteps ?? undefined,
    distanceInMeters: row.totalDistanceMeters ?? undefined,
    activeKilocalories: row.activeKilocalories ?? undefined,
    bmrKilocalories: row.bmrKilocalories ?? undefined,
    minHeartRateInBeatsPerMinute: positive(row.minHeartRate),
    maxHeartRateInBeatsPerMinute: positive(row.maxHeartRate),
    restingHeartRateInBeatsPerMinute: positive(row.restingHeartRate),
  };
}

function sleep(row: GarminExportSleep) {
  const stages = [
    row.deepSleepSeconds,
    row.lightSleepSeconds,
    row.remSleepSeconds,
  ];
  const asleep = stages.reduce<number>((sum, s) => sum + (s ?? 0), 0);
  return {
    summaryId: '',
    calendarDate: row.calendarDate,
    // The sync's OFF_WRIST: no stage, no score, only when sleep happened
    validation: row.sleepWindowConfirmationType,
    durationInSeconds: positive(asleep),
    deepSleepDurationInSeconds: row.deepSleepSeconds ?? undefined,
    lightSleepDurationInSeconds: row.lightSleepSeconds ?? undefined,
    remSleepInSeconds: row.remSleepSeconds ?? undefined,
    awakeDurationInSeconds: row.awakeSleepSeconds ?? undefined,
    overallSleepScore: { value: row.sleepScores?.overallScore },
  };
}

/** The fields we read of the export's JSON, as Garmin names them */
interface GarminExportDaily {
  calendarDate: string;
  totalSteps?: number | null;
  totalDistanceMeters?: number | null;
  activeKilocalories?: number | null;
  bmrKilocalories?: number | null;
  minHeartRate?: number | null;
  maxHeartRate?: number | null;
  restingHeartRate?: number | null;
}

interface GarminExportSleep {
  calendarDate: string;
  sleepWindowConfirmationType?: string;
  deepSleepSeconds?: number | null;
  lightSleepSeconds?: number | null;
  remSleepSeconds?: number | null;
  awakeSleepSeconds?: number | null;
  sleepScores?: { overallScore?: number };
}

interface GarminExportHealth {
  calendarDate: string;
  metrics?: { type: string; value?: number }[];
}

interface GarminExportMaxMet {
  calendarDate: string;
  vo2MaxValue?: number;
  maxMetCategory?: string;
  sport?: string;
}
