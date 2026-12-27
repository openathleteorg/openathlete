import {
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { type RoutePoint, planRouteDtoSchema } from '@openathlete/shared';

import { RoutePlanService } from './route-plan.service';
import { RoutingServiceService } from './routing-service.service';

const answer = {
  features: [
    {
      geometry: {
        coordinates: [
          [13, 51, 100],
          [13, 51.01, 100],
        ],
      },
      properties: { way_points: [0, 1] },
    },
  ],
};

describe('RoutePlanService', () => {
  const ask = jest.fn();
  const requireKey = jest.fn();
  const service = new RoutePlanService({
    ask,
    requireKey,
  } as unknown as RoutingServiceService);
  const plan = (body: object) =>
    service.plan(1, planRouteDtoSchema.parse(body));

  const answers = (...data: unknown[]) =>
    ask.mockResolvedValue({ data, limit: null });

  beforeEach(() => ask.mockReset());

  it('compares more loops only when there are wishes to compare by', async () => {
    ask.mockImplementation((_user, _use, requests: unknown[]) =>
      Promise.resolve({ data: requests.map(() => answer), limit: null }),
    );
    const loop = { points: [[51, 13]], distance: 5000 };

    expect(await plan(loop)).toMatchObject({ compared: 3 });
    expect(await plan({ ...loop, terrain: 'flat' })).toMatchObject({
      compared: 10,
      routes: { length: 3 },
    });
  });

  it('sends longitude first and one request for given points', async () => {
    answers(answer);

    const { routes } = await plan({
      points: [
        [51, 13],
        [51.01, 13],
      ],
      trail: true,
    });

    expect(routes).toHaveLength(1);
    const [, use, requests] = ask.mock.calls[0];
    expect(use).toBe('directions');
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain('foot-hiking');
    expect(requests[0].data.coordinates).toEqual([
      [13, 51],
      [13, 51.01],
    ]);
    expect(requests[0].data.options).not.toHaveProperty('round_trip');
  });

  describe('changing a route', () => {
    const leg = (from: number, to: number, altitude: number | null) => ({
      points: [
        [from, 13, altitude],
        [to, 13, altitude],
      ],
      segments: [[0, 1, 'paved']],
    });
    const body = {
      points: [50.99, 51, 51.005, 51.01, 51.02].map((lat) => [lat, 13]),
      kept: [leg(50.99, 51, 200), null, null, leg(51.01, 51.02, 200)],
    };

    it('asks once for each stretch and joins it to what stays', async () => {
      answers({
        features: [
          {
            geometry: {
              coordinates: [
                [13, 51, 100],
                [13, 51.005, 100],
                [13, 51.01, 100],
              ],
            },
            properties: { way_points: [0, 1, 2] },
          },
        ],
      });
      const { routes } = await plan(body);

      const [, , requests, options] = ask.mock.calls[0];
      expect(requests).toHaveLength(1);
      expect(requests[0].data.coordinates).toEqual([
        [13, 51],
        [13, 51.005],
        [13, 51.01],
      ]);
      expect(options).toEqual({ every: true });
      expect(routes).toHaveLength(1);
      expect(routes[0].points.map(([lat]) => lat)).toEqual([
        50.99, 51, 51.005, 51.01, 51.02,
      ]);
      expect(routes[0].waypoints).toEqual([0, 1, 2, 3, 4]);
      expect(routes[0].segments).toEqual([
        [0, 1, 'paved'],
        [1, 3, 'unknown'],
        [3, 4, 'paved'],
      ]);
      // The other height model does not make a hole of 100 m
      expect(routes[0]).toMatchObject({ ascent: 0, descent: 0 });
    });

    it('measures a route without a request, but not without a key', async () => {
      const whole = {
        points: [
          [51, 13],
          [51.01, 13],
        ],
        kept: [leg(51, 51.01, null)],
      };
      const { routes } = await plan(whole);
      expect(routes[0].ascent).toBeNull();
      expect(routes[0].distance).toBeCloseTo(1112, -1);
      expect(ask).not.toHaveBeenCalled();
      requireKey.mockRejectedValueOnce(new Error('ROUTING_KEY_REQUIRED'));
      await expect(plan(whole)).rejects.toThrow('ROUTING_KEY_REQUIRED');
    });

    it('does not join over a stretch without a way', async () => {
      answers({ features: [] });
      await expect(plan(body)).rejects.toThrow('ROUTING_NO_WAY');
    });

    it('takes one part between each two points, with real segments', () => {
      const { success } = planRouteDtoSchema.safeParse({
        ...body,
        kept: [null],
      });
      expect(success).toBe(false);
      expect(
        planRouteDtoSchema.safeParse({
          points: body.points.slice(0, 2),
          kept: [{ ...leg(1, 2, 0), segments: [[0, 2, 'paved']] }],
        }).success,
      ).toBe(false);
    });
  });

  it('refuses an answer without a way', async () => {
    answers({ features: [] });
    await expect(plan({ points: [[51, 13]], distance: 5000 })).rejects.toThrow(
      'ROUTING_NO_WAY',
    );
  });

  it('snaps a point, or says that no way is near', async () => {
    const point: [number, number] = [51, 13];
    answers({ locations: [{ location: [13.1, 51.1], snapped_distance: 12 }] });
    expect(await service.snap(1, { point, trail: false })).toEqual({
      point: [51.1, 13.1],
      distance: 12,
      radius: 300,
    });
    answers({ locations: [null] });
    expect(await service.snap(1, { point, trail: false })).toMatchObject({
      point: null,
    });
  });

  it('says when a limit kept loops from being compared', async () => {
    const limit = { per: 'minute', retryAfter: 12 };
    ask.mockResolvedValue({ data: [answer, answer], limit });
    expect(await plan({ points: [[51, 13]], distance: 5000 })).toMatchObject({
      compared: 2,
      limited: { asked: 3, by: limit },
    });
  });

  describe('what a way runs on', () => {
    const way: RoutePoint[] = [
      [51, 13, null],
      [51.01, 13, null],
    ];
    const ground = (north: number, value = 11) => ({
      features: [
        {
          geometry: {
            coordinates: [
              [13, 51],
              [13, 51 + north / 4],
              [13, 51 + north],
            ],
          },
          properties: {
            extras: {
              surface: {
                values: [
                  [0, 1, value && 3],
                  [1, 2, value],
                ],
              },
            },
          },
        },
      ],
    });

    it('is asked in one request that follows it closely', async () => {
      answers(ground(0.01));
      expect(await service.surfaces(1, way)).toEqual([
        { group: 'nature', share: 75 },
        { group: 'paved', share: 25 },
      ]);
      const [, use, requests] = ask.mock.calls[0];
      expect(use).toBe('directions');
      expect(requests).toHaveLength(1);
      const { coordinates } = requests[0].data;
      expect(coordinates).toHaveLength(50);
      expect(coordinates[0]).toEqual([13, 51]);
      expect(coordinates[49]).toEqual([13, 51.01]);
    });

    it('stays open when the service went another way, or none', async () => {
      answers(ground(0.02));
      expect(await service.surfaces(1, way)).toEqual([]);
      answers(ground(0.01, 0));
      expect(await service.surfaces(1, way)).toEqual([]);
      ask.mockRejectedValue(new UnprocessableEntityException());
      expect(await service.surfaces(1, way)).toEqual([]);
      ask.mockRejectedValue(new ForbiddenException());
      await expect(service.surfaces(1, way)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});
