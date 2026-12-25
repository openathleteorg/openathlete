import { Feature } from '@openathlete/shared';

import { REQUIRE_FEATURE_KEY } from '../../subscription/decorators/require-feature.decorator';
import { TrainingPlanController } from './training-plan.controller';

jest.mock('@garmin/fitsdk', () => ({}));

describe('TrainingPlanController early access', () => {
  const locked = Object.getOwnPropertyNames(
    TrainingPlanController.prototype,
  ).filter(
    (name) =>
      Reflect.getMetadata(
        REQUIRE_FEATURE_KEY,
        TrainingPlanController.prototype[name as keyof TrainingPlanController],
      ) === Feature.TRAINING_PLANS,
  );

  it('locks adding, changing and applying, never reading, moving or removing', () => {
    expect(locked.sort()).toEqual([
      'apply',
      'createFromCalendar',
      'createTemplate',
      'importTemplate',
      'updateTemplate',
    ]);
  });
});
