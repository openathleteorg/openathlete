import { Feature } from '@openathlete/shared';

import { REQUIRE_FEATURE_KEY } from '../../subscription/decorators/require-feature.decorator';
import { RoutePlanController } from './route-plan.controller';
import { RoutingServiceController } from './routing-service.controller';

describe('early access to planning on the map', () => {
  it('locks every request to the routing service', () => {
    expect(Reflect.getMetadata(REQUIRE_FEATURE_KEY, RoutePlanController)).toBe(
      Feature.TRAINING_ROUTES,
    );
  });

  it('locks saving and checking a key, never seeing or deleting one', () => {
    const handlers = RoutingServiceController.prototype;
    const locked = Object.getOwnPropertyNames(handlers).filter(
      (name) =>
        Reflect.getMetadata(
          REQUIRE_FEATURE_KEY,
          handlers[name as keyof RoutingServiceController],
        ) === Feature.TRAINING_ROUTES,
    );
    expect(locked.sort()).toEqual(['refresh', 'save']);
  });
});
