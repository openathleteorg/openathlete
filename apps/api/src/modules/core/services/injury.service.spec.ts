import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { INJURY_STATUS } from '@openathlete/shared';

import { InjuryService } from './injury.service';

const ownAthlete = { athleteId: 42, userId: 7 };
const coachAthlete = { athleteId: 43, userId: 99 };
const storedInjury = {
  athleteInjuryId: 5,
  athleteId: 42,
  location: 'Achilles left',
  painScore: 0.4,
  context: 'Sore since the long run',
  status: 'STABLE',
  sourceActivityId: null,
};

type Can = (action: string, subject: unknown) => boolean;

/**
 * The service asks CASL about the athlete, so the test rules answer the way
 * the ability factory does: own athlete, coached athlete, and nothing else.
 */
const allow =
  (allowed: number[]): Can =>
  (_action, subject) => {
    const athlete = subject as { athleteId?: number };
    return allowed.includes(athlete.athleteId ?? -1);
  };

const setup = (allowed: number[] = [42, 43]) => {
  const prisma = {
    athlete: {
      findUnique: jest.fn(
        async ({ where }: { where: { athleteId: number } }) =>
          where.athleteId === 42
            ? ownAthlete
            : where.athleteId === 43
              ? coachAthlete
              : null,
      ),
      findFirst: jest.fn(async () => ownAthlete),
    },
    athleteInjury: {
      findMany: jest.fn().mockResolvedValue([storedInjury]),
      findUnique: jest.fn(
        async ({ where }: { where: { athleteInjuryId: number } }) =>
          where.athleteInjuryId === storedInjury.athleteInjuryId
            ? { ...storedInjury }
            : null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...storedInjury,
        ...data,
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...storedInjury,
        ...data,
      })),
      delete: jest.fn().mockResolvedValue(storedInjury),
    },
  };
  const abilities = {
    getFor: jest.fn().mockResolvedValue({ can: allow(allowed) }),
  };
  const service = new InjuryService(prisma as never, abilities as never);
  return { prisma, service };
};

const user = { userId: 7 } as never;

describe('InjuryService reading', () => {
  it('reads the caller’s own log when no athlete is given', async () => {
    const { prisma, service } = setup();
    const injuries = await service.getInjuries(user);
    expect(prisma.athleteInjury.findMany).toHaveBeenCalledWith({
      where: { athleteId: ownAthlete.athleteId },
      orderBy: { updatedAt: 'desc' },
    });
    expect(injuries).toEqual([storedInjury]);
  });

  it('refuses the log of an athlete the user neither is nor coaches', async () => {
    const { service } = setup([42]);
    await expect(service.getInjuries(user, 43)).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('InjuryService recording by hand', () => {
  it('stores pain given out of 10 on the 0-1 scale, with no source activity', async () => {
    const { prisma, service } = setup();
    await service.createInjury(user, {
      location: 'Achilles left',
      painOutOf10: 4,
      status: INJURY_STATUS.STABLE,
      context: 'Sore since the long run',
    });

    expect(prisma.athleteInjury.create).toHaveBeenCalledWith({
      data: {
        athleteId: ownAthlete.athleteId,
        location: 'Achilles left',
        painScore: 0.4,
        status: INJURY_STATUS.STABLE,
        context: 'Sore since the long run',
      },
    });
  });

  it('keeps a whole out-of-ten score exact on the stored scale', async () => {
    const { prisma, service } = setup();
    for (const [outOfTen, stored] of [
      [3, 0.3],
      [7, 0.7],
      [10, 1],
      [0, 0],
    ]) {
      prisma.athleteInjury.create.mockClear();
      await service.createInjury(user, {
        location: 'Knee',
        painOutOf10: outOfTen as number,
        status: INJURY_STATUS.STABLE,
        context: '',
      });
      expect(prisma.athleteInjury.create.mock.calls[0][0].data.painScore).toBe(
        stored,
      );
    }
  });

  it('inserts a new row instead of merging into an open entry of the same location', async () => {
    const { prisma, service } = setup();
    await service.createInjury(user, {
      location: 'Achilles left',
      painOutOf10: 6,
      status: INJURY_STATUS.WORSENING,
      context: 'Worse after the race',
    });
    // One row per report: the log holds snapshots, so nothing is looked up
    expect(prisma.athleteInjury.findMany).not.toHaveBeenCalled();
    expect(prisma.athleteInjury.update).not.toHaveBeenCalled();
    expect(prisma.athleteInjury.create).toHaveBeenCalledTimes(1);
  });

  it('lets a coach record for an athlete they coach, and nobody else', async () => {
    const { prisma, service } = setup([42]);
    await expect(
      service.createInjury(
        user,
        {
          location: 'Knee',
          painOutOf10: 2,
          status: INJURY_STATUS.STABLE,
          context: '',
        },
        43,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.athleteInjury.create).not.toHaveBeenCalled();
  });

  it('says so when the athlete does not exist', async () => {
    const { service } = setup();
    await expect(
      service.createInjury(
        user,
        {
          location: 'Knee',
          painOutOf10: 2,
          status: INJURY_STATUS.STABLE,
          context: '',
        },
        999,
      ),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('InjuryService changing and deleting', () => {
  it('changes only the fields it was given, converting the pain score', async () => {
    const { prisma, service } = setup();
    await service.updateInjury(user, 5, {
      painOutOf10: 2,
      status: INJURY_STATUS.RESOLVED,
    });

    expect(prisma.athleteInjury.update).toHaveBeenCalledWith({
      where: { athleteInjuryId: 5 },
      data: { painScore: 0.2, status: INJURY_STATUS.RESOLVED },
    });
  });

  it('closes an entry without touching the pain it no longer knows', async () => {
    const { prisma, service } = setup();
    await service.updateInjury(user, 5, { status: INJURY_STATUS.RESOLVED });
    expect(prisma.athleteInjury.update.mock.calls[0][0].data).toEqual({
      status: INJURY_STATUS.RESOLVED,
    });
  });

  it('deletes a wrong entry', async () => {
    const { prisma, service } = setup();
    await expect(service.deleteInjury(user, 5)).resolves.toEqual({
      success: true,
    });
    expect(prisma.athleteInjury.delete).toHaveBeenCalledWith({
      where: { athleteInjuryId: 5 },
    });
  });

  it('refuses an entry of an athlete the user cannot change', async () => {
    const { prisma, service } = setup([]);
    await expect(
      service.updateInjury(user, 5, { status: INJURY_STATUS.RESOLVED }),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.deleteInjury(user, 5)).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.athleteInjury.update).not.toHaveBeenCalled();
    expect(prisma.athleteInjury.delete).not.toHaveBeenCalled();
  });

  it('answers 404 for an entry that does not exist', async () => {
    const { service } = setup();
    await expect(
      service.updateInjury(user, 999, { status: INJURY_STATUS.RESOLVED }),
    ).rejects.toThrow(NotFoundException);
    await expect(service.deleteInjury(user, 999)).rejects.toThrow(
      NotFoundException,
    );
  });
});
