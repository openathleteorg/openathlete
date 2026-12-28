import { EquipmentType, SportType } from '@openathlete/database';
import { CreateEquipmentDto } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { EquipmentService } from './equipment.service';

describe(EquipmentService.name, () => {
  let prisma: {
    athlete: { findFirst: jest.Mock };
    equipment: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    eventActivityEquipment: { findMany: jest.Mock };
  };
  let service: EquipmentService;
  const user = { userId: 1 } as unknown as AuthUser;

  beforeEach(() => {
    prisma = {
      athlete: { findFirst: jest.fn().mockResolvedValue({ athleteId: 12 }) },
      equipment: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn(),
        update: jest.fn(),
      },
      eventActivityEquipment: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new EquipmentService(prisma as unknown as PrismaService);
  });

  it('getMyEquipment sums carried distance from the pivot, plus the career offset', async () => {
    prisma.equipment.findMany.mockResolvedValue([
      { equipmentId: 5, distanceOffset: 15000000 },
      { equipmentId: 6, distanceOffset: 0 },
    ]);
    // Distance is read from the pivot (event_activity_equipment): a chain
    // carried as a secondary accrues its rides' distance too (#336 blocker 1).
    prisma.eventActivityEquipment.findMany.mockResolvedValue([
      { equipmentId: 5, eventActivity: { distance: 120000 } },
      { equipmentId: 6, eventActivity: { distance: 40000 } },
      { equipmentId: 6, eventActivity: { distance: 2000 } },
    ]);

    const result = await service.getMyEquipment(user);

    expect(result[0].totalDistance).toBe(15120000);
    expect(result[1].totalDistance).toBe(42000);
  });

  it('createEquipment un-defaults only the same type and sport', async () => {
    prisma.equipment.create.mockResolvedValue({ equipmentId: 7 });
    const dto = {
      name: 'Shimano chain',
      type: 'CHAIN',
      sports: ['CYCLING'],
      isDefault: true,
    } as unknown as CreateEquipmentDto;

    await service.createEquipment(user, dto);

    expect(prisma.equipment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: 'CHAIN',
          isDefault: true,
          sports: { hasSome: ['CYCLING'] },
        }),
      }),
    );
  });

  it('getDefaultEquipmentForSport only considers SHOE/BIKE (never CHAIN/CASSETTE)', async () => {
    prisma.equipment.findFirst.mockResolvedValue(null);

    const result = await service.getDefaultEquipmentForSport(
      user,
      'CYCLING' as SportType,
    );

    expect(result).toBeNull();
    expect(prisma.equipment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: { in: [EquipmentType.SHOE, EquipmentType.BIKE] },
        }),
      }),
    );
  });
});
