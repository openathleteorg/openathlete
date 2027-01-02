import { formatAxisValue } from '@/components/activity-analysis/format';
import { formatDayTotal } from '@/components/calendar/utils/day-total';
import { formatCompactKilometers } from '@/components/calendar/utils/week-summary';
import { formatMeters } from '@/components/coach-dashboard/coach-dashboard-format';
import { workText } from '@/components/player/player-text';
import { formatRecordDistance } from '@/components/records/record-metrics';
import { formatSportSpeed } from '@/components/session-builder/step-format';
import {
  formatKm,
  formatStepLength,
} from '@/components/session-builder/step-summary';
import { chartTotals } from '@/components/statistics/volume-data';
import { setsSummary } from '@/components/strength/sets-summary';
import { recordLabel } from '@/components/year-review/records';
import { overwriteGetLocale } from '@/paraglide/runtime';
import { formatDuration as formatWorkoutDuration } from '@/utils/workout/formatters';
import { afterEach, describe, expect, it } from 'vitest';

import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_TARGET_TYPE,
  formatDistance,
  formatSpeed,
  formatSpeedUnit,
  formatTarget,
  getDefaultUnitSystem,
  getSpeedUnitForSport,
  localSpeedUnit,
  metricDisplayUnit,
  metricFromDisplay,
  metricToDisplay,
  paceDistanceMeters,
  parseWorkoutText,
  serializeStepLine,
  toUnitElevation,
  toUnitTemperature,
  toUnitWeight,
} from '@openathlete/shared';

import { unitsFor } from './units';

describe('unit conversions', () => {
  it('converts weight and elevation', () => {
    expect(toUnitWeight(70, 'METRIC')).toEqual({ value: 70, unit: 'kg' });
    expect(toUnitWeight(70, 'IMPERIAL')).toEqual({ value: 154.3, unit: 'lb' });
    expect(toUnitElevation(100, 'METRIC')).toEqual({ value: 100, unit: 'm' });
    expect(toUnitElevation(100, 'IMPERIAL')).toEqual({
      value: 328,
      unit: 'ft',
    });
  });

  it('converts temperature with its offset', () => {
    expect(toUnitTemperature(20, 'METRIC')).toEqual({ value: 20, unit: '°C' });
    expect(toUnitTemperature(20, 'IMPERIAL')).toEqual({
      value: 68,
      unit: '°F',
    });
  });

  it('converts a distance to yards', () => {
    expect(formatDistance(100, 'yd')).toBe('109');
  });

  it('shows a sport in the unit of the system', () => {
    expect(localSpeedUnit('km/h', 'IMPERIAL')).toBe('mph');
    expect(localSpeedUnit('min/km', 'IMPERIAL')).toBe('min/mi');
    expect(localSpeedUnit('min/km', 'METRIC')).toBe('min/km');
    expect(getSpeedUnitForSport(SPORT_TYPE.RUNNING, 'IMPERIAL')).toBe('min/mi');
    expect(getSpeedUnitForSport(SPORT_TYPE.RUNNING)).toBe('min/km');
  });

  it('keeps swim and rowing paces over their usual distances', () => {
    expect(localSpeedUnit('min/100m', 'IMPERIAL')).toBe('min/100m');
    expect(localSpeedUnit('min/500m', 'IMPERIAL')).toBe('min/500m');
  });

  it('names mph, and splits imperial speeds per mile', () => {
    expect(formatSpeedUnit('mph')).toBe('mph');
    expect(paceDistanceMeters('mph')).toBe(1609.344);
    expect(paceDistanceMeters('km/h')).toBe(1000);
  });
});

describe('units of a screen', () => {
  const metric = unitsFor('METRIC');
  const imperial = unitsFor('IMPERIAL');
  afterEach(() => overwriteGetLocale(() => 'en'));

  it('shows distances in km or miles', () => {
    expect(metric.formatDist(5000)).toBe('5.00');
    expect(imperial.formatDist(1609.34)).toBe('1.00');
    expect(metric.distanceLabel).toBe('km');
    expect(imperial.distanceLabel).toBe('mi');
  });

  it("shows distances with the language's decimal separator", () => {
    overwriteGetLocale(() => 'de');
    expect(metric.formatDist(13570)).toBe('13,57');
    expect(metric.formatDist(1234560)).toBe('1234,56');
    expect(imperial.formatDist(1609.34)).toBe('1,00');
    expect(metric.formatSportDist(1000, 'min/km')).toBe('1,00 km');
  });

  it('shows yard pool distances in yards, in imperial only', () => {
    expect(imperial.formatSportDist(91.44, 'min/100m')).toBe('100 yd');
    // Swum in a metre pool: metres, beside the /100 m pace
    expect(imperial.formatSportDist(100, 'min/100m')).toBe('100 m');
    expect(imperial.formatSportDist(1609.34, 'min/km')).toBe('1.00 mi');
    expect(metric.formatSportDist(1000, 'min/100m')).toBe('1.00 km');
  });

  it('shows elevation in metres or feet', () => {
    expect(metric.elevation(100)).toBe(100);
    expect(imperial.elevation(100)).toBe(328);
  });

  it('shows a temperature', () => {
    expect(metric.formatTemp(20)).toBe('20.0 °C');
    expect(imperial.formatTemp(20)).toBe('68.0 °F');
  });
});

describe('body metrics', () => {
  it('converts what has an imperial unit', () => {
    expect(metricDisplayUnit(METRIC_TYPE.WEIGHT, 'IMPERIAL')).toBe('lb');
    expect(metricDisplayUnit(METRIC_TYPE.HEIGHT, 'IMPERIAL')).toBe('in');
    expect(metricDisplayUnit(METRIC_TYPE.DAILY_DISTANCE, 'IMPERIAL')).toBe(
      'mi',
    );
    expect(metricDisplayUnit(METRIC_TYPE.VMA, 'IMPERIAL')).toBe('mph');
    expect(metricToDisplay(METRIC_TYPE.WEIGHT, 100, 'IMPERIAL')).toBeCloseTo(
      220.462,
    );
  });

  it('converts a temperature deviation without an offset', () => {
    expect(
      metricToDisplay(METRIC_TYPE.SKIN_TEMP_DEVIATION, 1, 'IMPERIAL'),
    ).toBeCloseTo(1.8);
  });

  it('leaves ratios and metric users alone', () => {
    expect(metricDisplayUnit(METRIC_TYPE.BMI, 'IMPERIAL')).toBe('kg/m²');
    expect(metricToDisplay(METRIC_TYPE.BMI, 22, 'IMPERIAL')).toBe(22);
    expect(metricDisplayUnit(METRIC_TYPE.WEIGHT, 'METRIC')).toBe('kg');
    expect(metricToDisplay(METRIC_TYPE.WEIGHT, 70, 'METRIC')).toBe(70);
  });

  it('stores what is typed in the metric unit', () => {
    const stored = metricFromDisplay(METRIC_TYPE.WEIGHT, 154, 'IMPERIAL');
    expect(stored).toBeCloseTo(69.85, 2);
    expect(metricToDisplay(METRIC_TYPE.WEIGHT, stored, 'IMPERIAL')).toBeCloseTo(
      154,
    );
  });
});

describe('default unit system', () => {
  it('is imperial for US English, in any case', () => {
    expect(getDefaultUnitSystem('en-US')).toBe('IMPERIAL');
    expect(getDefaultUnitSystem('en-us')).toBe('IMPERIAL');
  });

  it('is metric otherwise', () => {
    expect(getDefaultUnitSystem('fr-FR')).toBe('METRIC');
    expect(getDefaultUnitSystem('en-GB')).toBe('METRIC');
    expect(getDefaultUnitSystem()).toBe('METRIC');
  });
});

// Existing callers rely on these signatures and strings
describe('existing formatters', () => {
  it('still return strings', () => {
    expect(formatDistance(5000)).toBe('5.00');
    expect(formatSpeed(10, 'km/h')).toBe('36.00');
  });

  it('format screen helpers in imperial when requested', () => {
    const imperial = unitsFor('IMPERIAL');
    expect(formatAxisValue(1609.34, 'distance', imperial)).toBe('1.00 mi');
    expect(formatMeters(1609.344, imperial)).toBe('1 mi');
    expect(formatCompactKilometers(1609.34, 'en-US', 'IMPERIAL')).toBe('1');
    expect(
      formatDayTotal(
        {
          duration: { planned: 0, done: 0 },
          distance: { planned: 0, done: 1609.34 },
          elevation: { planned: 0, done: 0 },
          sessions: { done: 0, missed: 0, pending: 0 },
        },
        'en-US',
        'IMPERIAL',
      ),
    ).toBe('1 mi');
    expect(
      formatWorkoutDuration(
        WORKOUT_DURATION_TYPE.DISTANCE,
        1609.34,
        'IMPERIAL',
      ),
    ).toBe('1 mi');
    expect(
      formatWorkoutDuration(WORKOUT_DURATION_TYPE.DISTANCE, 400, 'IMPERIAL'),
    ).toBe('400 m');
    expect(
      formatWorkoutDuration(WORKOUT_DURATION_TYPE.DISTANCE, 91.44, 'IMPERIAL'),
    ).toBe('100 yd');
    expect(
      formatTarget(
        {
          targetType: WORKOUT_TARGET_TYPE.WEIGHT,
          targetValue: 100,
        } as Parameters<typeof formatTarget>[0],
        undefined,
        undefined,
        undefined,
        undefined,
        'IMPERIAL',
      ),
    ).toBe('220.5 lb');
    expect(metricDisplayUnit(METRIC_TYPE.VERTICAL_SPEED_AVG, 'IMPERIAL')).toBe(
      'ft/h',
    );
    expect(
      setsSummary(
        [
          {
            work: { type: WORKOUT_DURATION_TYPE.REPS, value: 8 },
            load: 100,
            rpe: null,
            rest: null,
          },
        ],
        'IMPERIAL',
      ),
    ).toBe('1 × 8 · 220.5 lb');
    expect(
      setsSummary(
        [
          {
            work: { type: WORKOUT_DURATION_TYPE.DISTANCE, value: 100 },
            load: null,
            rpe: null,
            rest: null,
          },
        ],
        'IMPERIAL',
      ),
    ).toBe('1 × 109yd');
    expect(formatKm(1609.344, 'IMPERIAL')).toBe('1 mi');
    // A total converts; a step keeps the unit it was planned in
    expect(formatKm(400, 'IMPERIAL')).toBe('0.25 mi');
    expect(
      formatStepLength(
        { durationType: WORKOUT_DURATION_TYPE.DISTANCE, durationValue: 400 },
        'IMPERIAL',
      ),
    ).toBe('400 m');
    const imperialRun = parseWorkoutText('- 1mi 7:30/mi', {
      sport: SPORT_TYPE.RUNNING,
    });
    expect(imperialRun.issues).toEqual([]);
    expect(
      serializeStepLine(imperialRun.steps[0], {
        sport: SPORT_TYPE.RUNNING,
        unitSystem: 'IMPERIAL',
      }),
    ).toBe('1mi 7:30/mi');
    const imperialBike = parseWorkoutText('- 10m 20mph', {
      sport: SPORT_TYPE.CYCLING,
    });
    expect(imperialBike.issues).toEqual([]);
    expect(
      serializeStepLine(imperialBike.steps[0], {
        sport: SPORT_TYPE.CYCLING,
        unitSystem: 'IMPERIAL',
      }),
    ).toBe('10m 20mph');
    const imperialWeight = parseWorkoutText('- 10reps 135lb', {
      sport: SPORT_TYPE.STRENGTH,
    });
    expect(imperialWeight.issues).toEqual([]);
    expect(
      serializeStepLine(imperialWeight.steps[0], {
        sport: SPORT_TYPE.STRENGTH,
        unitSystem: 'IMPERIAL',
      }),
    ).toBe('10reps 135lb');
    expect(
      workText(
        {
          kind: 'work',
          key: 'k',
          block: 0,
          name: 'Squat',
          exerciseRef: null,
          work: { type: WORKOUT_DURATION_TYPE.DISTANCE, value: 100 },
          load: 100,
          rpe: null,
          tempo: null,
          side: null,
          notes: null,
          set: 1,
          sets: 3,
          round: null,
          rounds: null,
          group: null,
          stepType: null,
        },
        'IMPERIAL',
      ),
    ).toBe('109 yd · 220.5 lb');
    expect(
      recordLabel(
        {
          type: 'SPEED',
          family: 'RUN',
          distance: 1609.34,
          duration: null,
          value: 360,
          previous: null,
          date: new Date('2026-01-01'),
        },
        'IMPERIAL',
      ),
    ).toBe('1 mi');
    expect(formatRecordDistance(1609.34, 'IMPERIAL')).toBe('1 mi');
    // Race distances keep their names
    expect(formatRecordDistance(400, 'IMPERIAL')).toBe('400 m');
    expect(formatRecordDistance(5000, 'IMPERIAL')).toBe('5 km');
    expect(formatRecordDistance(402.336, 'IMPERIAL')).toBe('0.25 mi');
    overwriteGetLocale(() => 'de');
    expect(formatRecordDistance(402.336, 'IMPERIAL')).toBe('0,25 mi');
    expect(formatRecordDistance(21097.5)).toBe('21,1 km');
    overwriteGetLocale(() => 'en');
    expect(formatSportSpeed(10, SPORT_TYPE.CYCLING, 'IMPERIAL')).toBe(
      '22.4 mph',
    );
    expect(
      chartTotals(
        [
          {
            period: '2026-W01',
            partial: false,
            sports: [
              {
                sport: SPORT_TYPE.RUNNING,
                movingTime: 3600,
                distance: 1609.34,
                elevationGain: 100,
                count: 1,
              },
            ],
          },
        ],
        'distance',
        'IMPERIAL',
      )[0],
    ).toBeCloseTo(1, 2);
  });
});
