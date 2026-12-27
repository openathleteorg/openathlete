import { Feature } from '@openathlete/shared';

import { REQUIRE_FEATURE_KEY } from '../../subscription/decorators/require-feature.decorator';
import { TrainingRouteController } from './training-route.controller';

jest.mock('@garmin/fitsdk', () => ({}));

describe('TrainingRouteController early access', () => {
  const locked = Object.getOwnPropertyNames(
    TrainingRouteController.prototype,
  ).filter(
    (name) =>
      Reflect.getMetadata(
        REQUIRE_FEATURE_KEY,
        TrainingRouteController.prototype[
          name as keyof TrainingRouteController
        ],
      ) === Feature.TRAINING_ROUTES,
  );

  it('locks choosing a route and asking what it runs on, never seeing, downloading or removing one', () => {
    expect(locked.sort()).toEqual(['candidates', 'set', 'surfaces']);
  });
});
