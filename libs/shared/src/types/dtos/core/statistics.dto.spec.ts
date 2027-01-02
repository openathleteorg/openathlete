import { describe, expect, it } from 'vitest';

import { getStatisticsDurabilityQuerySchema } from './statistics.dto';

const query = {
  athleteId: '3',
  sport: 'RUNNING',
  from: '2026-08-01T00:00:00Z',
  to: '2026-11-01T00:00:00Z',
};

describe('getStatisticsDurabilityQuerySchema', () => {
  it('leaves ground contact out for the apps that do not ask for it', () => {
    expect(
      getStatisticsDurabilityQuerySchema.parse(query).groundContact,
    ).toBeUndefined();
  });

  it.each([
    ['1', true],
    ['0', false],
  ])('reads groundContact=%s as %s', (groundContact, expected) => {
    expect(
      getStatisticsDurabilityQuerySchema.parse({ ...query, groundContact })
        .groundContact,
    ).toBe(expected);
  });
});
