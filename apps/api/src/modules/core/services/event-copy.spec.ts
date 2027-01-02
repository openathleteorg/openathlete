import { SourceEvent, copyTo, copyableBy } from './event-copy';

describe('copyTo', () => {
  it('copies a race with its links, place and origin, not its result', () => {
    const race = {
      eventId: 1,
      athleteId: 7,
      name: 'Lake trail',
      type: 'COMPETITION',
      startDate: new Date('2027-05-02T07:00:00Z'),
      endDate: new Date('2027-05-02T12:00:00Z'),
      training: null,
      note: null,
      questionnaire: null,
      athlete: { user: { timeZone: 'Europe/Paris' } },
      competition: {
        eventCompetitionId: 3,
        eventId: 1,
        relatedActivityId: 9,
        sport: 'TRAIL_RUNNING',
        description: '',
        goalDistance: 42000,
        goalElevationGain: null,
        goalDuration: null,
        goalRpe: null,
        priority: 'A',
        links: [{ label: 'Website', url: 'https://example.com/race' }],
        locationName: 'Annecy',
        latitude: 45.9,
        longitude: 6.12,
        source: 'example',
        externalId: 'race-42',
      },
    } as unknown as SourceEvent;

    const copy = copyTo(race, {
      athleteId: 8,
      startDate: race.startDate,
      endDate: race.endDate,
      keepLoad: false,
    });

    expect(copy.competition?.create).toEqual({
      sport: 'TRAIL_RUNNING',
      description: '',
      goalDistance: 42000,
      goalElevationGain: null,
      goalDuration: null,
      goalRpe: null,
      priority: 'A',
      links: [{ label: 'Website', url: 'https://example.com/race' }],
      locationName: 'Annecy',
      latitude: 45.9,
      longitude: 6.12,
      source: 'example',
      externalId: 'race-42',
    });
  });
});

describe('copyableBy', () => {
  const training = { eventId: 1, questionnaire: null };
  const own = { eventId: 2, questionnaire: { questionnaireId: 20 } };
  const colleagues = { eventId: 3, questionnaire: { questionnaireId: 30 } };
  const prisma = {
    questionnaire: {
      findMany: jest.fn().mockResolvedValue([{ questionnaireId: 20 }]),
    },
  } as never;

  it("leaves another coach's questionnaire out of a copied week", async () => {
    await expect(
      copyableBy(prisma, 7, [training, own, colleagues]),
    ).resolves.toEqual([training, own]);
  });

  it('refuses to copy it alone', async () => {
    await expect(copyableBy(prisma, 7, [colleagues])).rejects.toThrow(
      'Questionnaire not found',
    );
  });
});
