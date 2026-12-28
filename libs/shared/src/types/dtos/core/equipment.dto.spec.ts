import { describe, expect, it } from 'vitest';

import { EQUIPMENT_TYPE, SPORT_TYPE } from '../../misc';
import { createEquipmentDtoSchema } from './equipment.dto';

const valid = {
  name: 'Trek Marlin',
  type: EQUIPMENT_TYPE.BIKE,
  sports: [SPORT_TYPE.CYCLING],
  isDefault: false,
};

describe('createEquipmentDtoSchema', () => {
  it('accepts a non-negative career distance offset', () => {
    const parsed = createEquipmentDtoSchema.parse({
      ...valid,
      distanceOffset: 15000,
    });
    expect(parsed.distanceOffset).toBe(15000);
  });

  it('rejects a negative career distance offset', () => {
    expect(
      createEquipmentDtoSchema.safeParse({
        ...valid,
        distanceOffset: -1,
      }).success,
    ).toBe(false);
  });

  it('allows an omitted career distance offset', () => {
    const parsed = createEquipmentDtoSchema.parse({ ...valid });
    expect(parsed.distanceOffset).toBeUndefined();
  });
});
