import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { parseErgMrc } from './erg-mrc.parser';
import { WorkoutFileError } from './imported-workout';

// Shapes of the files TrainingPeaks writes: CRLF, tabs, a text section
const MRC = [
  '[COURSE HEADER]',
  'VERSION = 2',
  'UNITS = ENGLISH',
  'DESCRIPTION = Over-unders',
  'FILE NAME = OU 4x8',
  'MINUTES PERCENT',
  '[END COURSE HEADER]',
  '[COURSE DATA]',
  '0.00\t40',
  '10.00\t75',
  '10.00\t95',
  '12.00\t95',
  '12.00\t105',
  '13.00\t105',
  '13.00\t50',
  '23.00\t40',
  '[END COURSE DATA]',
  '[COURSE TEXT]',
  '600\tFirst over\t10',
  '[END COURSE TEXT]',
].join('\r\n');

describe('parseErgMrc', () => {
  it('turns the profile of an MRC into steps in FTP shares', () => {
    const workout = parseErgMrc(MRC);

    expect(workout.name).toBe('OU 4x8');
    expect(workout.description).toBe('Over-unders');
    expect(workout.sport).toBe(SPORT_TYPE.CYCLING);
    expect(workout.steps.map((s) => [s.stepType, s.durationValue])).toEqual([
      [WORKOUT_STEP_TYPE.WARMUP, 600],
      [WORKOUT_STEP_TYPE.STEADY, 120],
      [WORKOUT_STEP_TYPE.STEADY, 60],
      [WORKOUT_STEP_TYPE.COOLDOWN, 600],
    ]);
    expect(workout.steps[0].targets?.[0]).toEqual({
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetMin: 0.4,
      targetMax: 0.75,
      metricType: METRIC_TYPE.FTP_CYCLING,
    });
    expect(workout.steps[1].targets?.[0]).toMatchObject({ targetValue: 0.95 });
    expect(workout.steps[1].notes).toBe('First over');
    expect(workout.warnings.map((w) => w.code)).toEqual([
      'ramp_as_range',
      'ramp_as_range',
    ]);
  });

  it('turns ERG watts into FTP shares when the header gives the FTP', () => {
    const workout = parseErgMrc(
      [
        '[COURSE HEADER]',
        'FTP = 250',
        'MINUTES WATTS',
        '[END COURSE HEADER]',
        '[COURSE DATA]',
        '0 200',
        '5 200',
        '[END COURSE DATA]',
      ].join('\n'),
    );
    expect(workout.steps[0].targets?.[0]).toEqual({
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetValue: 0.8,
      metricType: METRIC_TYPE.FTP_CYCLING,
    });
  });

  it('keeps absolute watts when an ERG has no FTP', () => {
    const workout = parseErgMrc(
      '[COURSE HEADER]\nMINUTES WATTS\n[END COURSE HEADER]\n[COURSE DATA]\n0 180\n2 180\n[END COURSE DATA]',
    );
    expect(workout.steps[0].targets?.[0]).toEqual({
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetValue: 180,
      metricType: null,
    });
  });

  it('refuses what is not an ERG or MRC', () => {
    expect(() => parseErgMrc('<workout_file/>')).toThrow(WorkoutFileError);
  });
});
