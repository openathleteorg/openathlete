import {
  METRIC_TYPE,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { WorkoutFileError } from './imported-workout';
import { parseZwo } from './zwo.parser';

// Written by hand after the community reference, in the shapes TrainingPeaks
// and intervals.icu export: mixed tag case, ranges, cadence, messages
const BIKE = `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
  <author>Coach Test</author>
  <name>Sweet spot 3 x 10'</name>
  <description>Three blocks &amp; easy spin</description>
  <sportType>bike</sportType>
  <tags><tag name="SST"/></tags>
  <workout>
    <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
    <IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.9" OffPower="0.55" Cadence="90" CadenceResting="85">
      <textevent timeoffset="0" message="Stay seated"/>
    </IntervalsT>
    <steadystate Duration="300" PowerLow="0.6" PowerHigh="0.7"/>
    <FreeRide Duration="120" FlatRoad="1"/>
    <MaxEffort Duration="20"/>
    <SteadyState Duration="60" Power="1.2"/>
    <Cooldown Duration="600" PowerLow="0.7" PowerHigh="0.4"/>
  </workout>
</workout_file>`;

describe('parseZwo', () => {
  it('reads a bike workout in order, with FTP shares, repeats and cadence', () => {
    const workout = parseZwo(BIKE);

    expect(workout.name).toBe("Sweet spot 3 x 10'");
    expect(workout.description).toBe('Three blocks & easy spin');
    expect(workout.sport).toBe(SPORT_TYPE.CYCLING);
    expect(workout.steps.map((s) => s.stepType)).toEqual([
      WORKOUT_STEP_TYPE.WARMUP,
      WORKOUT_STEP_TYPE.REPEAT,
      WORKOUT_STEP_TYPE.STEADY,
      WORKOUT_STEP_TYPE.FREE,
      WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
      WORKOUT_STEP_TYPE.STEADY,
      WORKOUT_STEP_TYPE.COOLDOWN,
    ]);

    const [warmup, repeat, , , maxEffort, steady, cooldown] = workout.steps;
    expect(warmup).toMatchObject({
      durationType: WORKOUT_DURATION_TYPE.TIME,
      durationValue: 600,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.POWER,
          targetMin: 0.45,
          targetMax: 0.75,
          metricType: METRIC_TYPE.FTP_CYCLING,
        },
      ],
    });
    // A cooldown going down keeps its range the right way round
    expect(cooldown.targets?.[0]).toMatchObject({
      targetMin: 0.4,
      targetMax: 0.7,
    });

    expect(repeat.repeatBlock?.repetitions).toBe(3);
    const [on, off] = repeat.repeatBlock!.childSteps;
    expect(on).toMatchObject({
      stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
      durationValue: 600,
      notes: 'Stay seated',
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.POWER,
          targetValue: 0.9,
          metricType: METRIC_TYPE.FTP_CYCLING,
        },
        { targetType: WORKOUT_TARGET_TYPE.CADENCE, targetValue: 90 },
      ],
    });
    expect(off).toMatchObject({
      stepType: WORKOUT_STEP_TYPE.INTERVAL_REST,
      durationValue: 300,
      targets: [
        { targetType: WORKOUT_TARGET_TYPE.POWER, targetValue: 0.55 },
        { targetType: WORKOUT_TARGET_TYPE.CADENCE, targetValue: 85 },
      ],
    });

    expect(maxEffort.notes).toBe('Max effort');
    expect(steady.targets?.[0]).toMatchObject({ targetValue: 1.2 });
  });

  it('reports every ramp it turned into a range', () => {
    const { warnings } = parseZwo(BIKE);
    expect(warnings.filter((w) => w.code === 'ramp_as_range')).toHaveLength(2);
  });

  it('keeps a run workout in meters, in shares of threshold pace', () => {
    const workout = parseZwo(`<workout_file>
      <name>Track</name><sportType>run</sportType>
      <durationType>distance</durationType>
      <workout>
        <IntervalsT Repeat="6" OnDuration="400" OffDuration="200" OnPower="1.05" OffPower="0.6"/>
      </workout>
    </workout_file>`);

    expect(workout.sport).toBe(SPORT_TYPE.RUNNING);
    const [on, off] = workout.steps[0].repeatBlock!.childSteps;
    expect(on).toMatchObject({
      durationType: WORKOUT_DURATION_TYPE.DISTANCE,
      durationValue: 400,
      targets: [
        {
          targetType: WORKOUT_TARGET_TYPE.PACE,
          targetValue: 1.05,
          metricType: METRIC_TYPE.PACE_THRESHOLD,
        },
      ],
    });
    expect(off.targets).toEqual([
      {
        targetType: WORKOUT_TARGET_TYPE.PACE,
        targetValue: 0.6,
        metricType: METRIC_TYPE.PACE_THRESHOLD,
      },
    ]);
    expect(workout.warnings).toEqual([]);
  });

  it('notes elements it does not know instead of failing', () => {
    const workout = parseZwo(`<workout_file><workout>
      <SteadyState Duration="60" Power="0.5"/>
      <Teleport Duration="5"/>
    </workout></workout_file>`);
    expect(workout.steps).toHaveLength(1);
    expect(workout.warnings).toEqual([
      { code: 'unknown_element', detail: 'teleport' },
    ]);
  });

  it('tells a file of another format from a broken or empty one', () => {
    const reason = (xml: string) => {
      try {
        parseZwo(xml);
        return null;
      } catch (error) {
        return (error as WorkoutFileError).reason;
      }
    };
    expect(reason('<gpx></gpx>')).toBe('not_this_format');
    expect(reason('<workout_file><name>x</name></workout_file>')).toBe(
      'malformed',
    );
    expect(reason('<workout_file><workout></workout></workout_file>')).toBe(
      'empty',
    );
  });
});
