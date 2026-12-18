import { Prisma, SportType } from '@openathlete/database';

// Default 5-zone heart rate system for new athletes
// Colors chosen to be coherent and compatible with color inputs (hex)
const DEFAULT_HR_ZONES = [
  {
    name: 'Zone 1',
    description: 'Recovery',
    min: 0,
    max: 131,
    color: '#9CA3AF',
  },
  {
    name: 'Zone 2',
    description: 'Endurance',
    min: 132,
    max: 142,
    color: '#22C55E',
  },
  {
    name: 'Zone 3',
    description: 'Tempo',
    min: 143,
    max: 152,
    color: '#EAB308',
  },
  {
    name: 'Zone 4',
    description: 'Threshold',
    min: 153,
    max: 163,
    color: '#F97316',
  },
  {
    name: 'Zone 5',
    description: 'VO2 Max',
    min: 164,
    max: 220,
    color: '#EF4444',
  },
];

/** The default heart rate zones, as a nested create under an athlete */
export function defaultHeartrateZones(): Prisma.TrainingZoneCreateWithoutAthleteInput[] {
  const allSports = Object.values(SportType) as SportType[];
  return DEFAULT_HR_ZONES.map((z, index) => ({
    name: z.name,
    description: z.description,
    index,
    type: 'HEARTRATE',
    color: z.color,
    values: { create: [{ min: z.min, max: z.max, sports: allSports }] },
  }));
}
