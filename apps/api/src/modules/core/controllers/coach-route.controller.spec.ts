import { Feature } from '@openathlete/shared';

import { REQUIRE_FEATURE_KEY } from '../../subscription/decorators/require-feature.decorator';
import { CoachRouteController } from './coach-route.controller';

jest.mock('@garmin/fitsdk', () => ({}));

describe('CoachRouteController early access', () => {
  const locked = Object.getOwnPropertyNames(
    CoachRouteController.prototype,
  ).filter(
    (name) =>
      Reflect.getMetadata(
        REQUIRE_FEATURE_KEY,
        CoachRouteController.prototype[name as keyof CoachRouteController],
      ) === Feature.TRAINING_ROUTES,
  );

  it('locks keeping new routes, never seeing, renaming or deleting those kept', () => {
    expect(locked.sort()).toEqual([
      'createFromRun',
      'createPlanned',
      'listRuns',
      'upload',
    ]);
  });
});
