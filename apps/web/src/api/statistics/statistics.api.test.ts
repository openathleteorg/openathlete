import client from '@/utils/axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import { StatisticsAPI } from './statistics.api';

vi.mock('@/utils/axios', () => ({
  default: { get: vi.fn() },
  routes: { statistics: { durability: '/statistics/durability' } },
}));

describe('StatisticsAPI.getDurability', () => {
  beforeEach(() => vi.mocked(client.get).mockResolvedValue({ data: {} }));

  it('asks for the ground contact drift, which the API sends on request only', async () => {
    await StatisticsAPI.getDurability({
      athleteId: 3,
      sport: SPORT_TYPE.RUNNING,
      from: new Date('2026-08-01T00:00:00Z'),
      to: new Date('2026-11-01T00:00:00Z'),
    });
    expect(client.get).toHaveBeenCalledWith('/statistics/durability', {
      params: expect.objectContaining({ groundContact: 1, lab: 1 }),
    });
  });
});
