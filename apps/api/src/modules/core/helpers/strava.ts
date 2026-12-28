import { ActivitySegmentType, SportType } from '@openathlete/database';
import { ActivityStream } from '@openathlete/shared';

import { StravaLap } from '../types/connector';
import { calculateSegmentMetrics, toSegmentColumns } from './activity-segment';

/**
 * Maps Strava sport type to our sport type
 * @param type - Strava sport type (AlpineSki, BackcountrySki, Badminton, Canoeing, Crossfit, EBikeRide, Elliptical, EMountainBikeRide, Golf, GravelRide, Handcycle, HighIntensityIntervalTraining, Hike, IceSkate, InlineSkate, Kayaking, Kitesurf, MountainBikeRide, NordicSki, Pickleball, Pilates, Racquetball, Ride, RockClimbing, RollerSki, Rowing, Run, Sail, Skateboard, Snowboard, Snowshoe, Soccer, Squash, StairStepper, StandUpPaddling, Surfing, Swim, TableTennis, Tennis, TrailRun, Velomobile, VirtualRide, VirtualRow, VirtualRun, Walk, WeightTraining, Wheelchair, Windsurf, Workout, Yoga)
 * @returns sport type
 */
export const mapStravaSportType = (type: string): SportType => {
  switch (type) {
    case 'Run':
      return SportType.RUNNING;
    case 'TrailRun':
      return SportType.TRAIL_RUNNING;
    case 'Ride':
      return SportType.CYCLING;
    case 'Swim':
      return SportType.SWIMMING;
    case 'RockClimbing':
      return SportType.ROCK_CLIMBING;
    case 'Hike':
      return SportType.HIKING;
    case 'Crossfit':
      return SportType.CROSSFIT;
    case 'Yoga':
      return SportType.YOGA;
    case 'AlpineSki':
      return SportType.ALPINE_SKI;
    case 'BackcountrySki':
      return SportType.BACKCOUNTRY_SKI;
    case 'Badminton':
      return SportType.BADMINTON;
    case 'Canoeing':
      return SportType.CANOEING;
    case 'EBikeRide':
      return SportType.E_BIKE_RIDE;
    case 'Elliptical':
      return SportType.ELLIPTICAL;
    case 'EMountainBikeRide':
      return SportType.E_MOUNTAIN_BIKE_RIDE;
    case 'Golf':
      return SportType.GOLF;
    case 'GravelRide':
      return SportType.GRAVEL_RIDE;
    case 'Handcycle':
      return SportType.HANDCYCLE;
    case 'HighIntensityIntervalTraining':
      return SportType.HIGH_INTENSITY_INTERVAL_TRAINING;
    case 'IceSkate':
      return SportType.ICE_SKATE;
    case 'InlineSkate':
      return SportType.INLINE_SKATE;
    case 'Kayaking':
      return SportType.KAYAKING;
    case 'Kitesurf':
      return SportType.KITESURF;
    case 'MountainBikeRide':
      return SportType.MOUNTAIN_BIKE_RIDE;
    case 'NordicSki':
      return SportType.NORDIC_SKI;
    case 'Pickleball':
      return SportType.PICKLEBALL;
    case 'Pilates':
      return SportType.PILATES;
    case 'Racquetball':
      return SportType.RACQUETBALL;
    case 'RollerSki':
      return SportType.ROLLER_SKI;
    case 'Rowing':
      return SportType.ROWING;
    case 'Sail':
      return SportType.SAIL;
    case 'Skateboard':
      return SportType.SKATEBOARD;
    case 'Snowboard':
      return SportType.SNOWBOARD;
    case 'Snowshoe':
      return SportType.SNOWSHOE;
    case 'Soccer':
      return SportType.SOCCER;
    case 'Squash':
      return SportType.SQUASH;
    case 'StairStepper':
      return SportType.STAIR_STEPPER;
    case 'StandUpPaddling':
      return SportType.STAND_UP_PADDLING;
    case 'Surfing':
      return SportType.SURFING;
    case 'TableTennis':
      return SportType.TABLE_TENNIS;
    case 'Tennis':
      return SportType.TENNIS;
    case 'Velomobile':
      return SportType.VELOMOBILE;
    case 'VirtualRide':
      return SportType.VIRTUAL_RIDE;
    case 'VirtualRow':
      return SportType.VIRTUAL_ROW;
    case 'VirtualRun':
      return SportType.VIRTUAL_RUN;
    case 'Walk':
      return SportType.WALK;
    case 'WeightTraining':
      return SportType.WEIGHT_TRAINING;
    case 'Wheelchair':
      return SportType.WHEELCHAIR;
    case 'Windsurf':
      return SportType.WINDSURF;
    case 'Workout':
      return SportType.WORKOUT;
    case 'Triathlon':
      return SportType.TRIATHLON;
    case 'Duathlon':
      return SportType.DUATHLON;
    default:
      return SportType.OTHER;
  }
};

/**
 * The sport of a Strava activity. `sport_type` tells a trail run from a run
 * and a gravel ride from a ride; `type`, kept for old payloads, folds them
 * into Run and Ride.
 */
export const stravaActivitySport = (activity: {
  sport_type?: string | null;
  type?: string | null;
}): SportType => mapStravaSportType(activity.sport_type || activity.type || '');

/** Strava's perceived exertion (1-10) on our 0-1 RPE scale. */
export const stravaRpe = (
  perceivedExertion: number | null | undefined,
): number | null =>
  perceivedExertion != null &&
  Number.isFinite(perceivedExertion) &&
  perceivedExertion >= 1 &&
  perceivedExertion <= 10
    ? perceivedExertion / 10
    : null;

/**
 * The laps of a detailed Strava activity as activity segments. Strava dates
 * them from the clock, its streams count seconds from the start.
 */
export function stravaLaps(
  activity: { start_date: string; laps?: StravaLap[] },
  stream: ActivityStream,
) {
  if (!stream.time?.length) return [];
  const start = Date.parse(activity.start_date);
  return (activity.laps ?? [])
    .map((lap) => {
      const from = (Date.parse(lap.start_date) - start) / 1000;
      return { lap, from, to: from + lap.elapsed_time };
    })
    .filter(({ from, to }) => from >= 0 && to > from)
    .map(({ lap, from, to }, orderIndex) => ({
      segmentType: ActivitySegmentType.LAP,
      name: lap.name ?? `Lap ${orderIndex + 1}`,
      orderIndex,
      startTimeSeconds: Math.round(from),
      endTimeSeconds: Math.round(to),
      ...toSegmentColumns(
        calculateSegmentMetrics(stream, from, to, {
          distance: lap.distance,
          movingTime: lap.moving_time,
        }),
      ),
    }));
}
