import { MetricType, MigrationSource } from '@openathlete/database';
import { SPORT_TYPE } from '@openathlete/shared';

import { readMigration } from '.';
import { readTrainingPeaks } from './trainingpeaks.adapter';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

// Columns as public tools read TrainingPeaks' workout summary; quoted
// fields with commas, line breaks and doubled quotes
const WORKOUTS = [
  'Title,WorkoutType,WorkoutDescription,PlannedDuration,PlannedDistanceInMeters,WorkoutDay,CoachComments,AthleteComments,DistanceInMeters,TimeTotalInHours',
  '"VO2 5x3\'","Bike","5 x 3 min @ 120%, 3 min easy",1.25,,2026-11-30,"Keep cadence > 95","Hard, but ""good""",,',
  'Long run,Run,"Easy, conversational\nLast 20 min at marathon pace",2,24000,2026-12-06,,,,',
  'Morning ride,Bike,,,,2026-11-29,,,42000,1.4',
  'Rest,Day Off,,,,2026-12-01,,,,',
  'Paddle,Kayak,Technique,1,,2026-12-02,,,,',
].join('\r\n');

const METRICS = [
  'Timestamp,Type,Value',
  '2026-11-30 07:00:00,Weight (kg),70.4',
  '2026-11-30 21:00:00,Weight (kg),70.9',
  '2026-11-30 07:00:00,HRV,62',
  '2026-11-30 07:00:00,Sleep Hours,7.5',
  '2026-11-30 07:00:00,Pulse,48',
  // As real exports name them
  '2026-12-01 07:00:00,Weight Kilograms,67.9',
  '2026-12-01 07:00:00,Percent Fat,7.5',
  '2026-12-01 07:00:00,Time In Deep Sleep,1.38',
  '2026-11-30 07:00:00,Mood,4',
].join('\n');

const file = (path: string, text: string) => ({
  path,
  bytes: Buffer.from(text),
});

describe('readTrainingPeaks', () => {
  const bundle = readTrainingPeaks([
    file('export/workouts.csv', WORKOUTS),
    file('export/metrics.csv', METRICS),
  ]);

  it('turns planned workouts into sessions, with the comments', () => {
    expect(bundle.sessions.map((s) => [s.date, s.name, s.sport])).toEqual([
      ['2026-11-30', "VO2 5x3'", SPORT_TYPE.CYCLING],
      ['2026-12-06', 'Long run', SPORT_TYPE.RUNNING],
      ['2026-12-02', 'Paddle', SPORT_TYPE.OTHER],
    ]);
    const [vo2, long] = bundle.sessions;
    expect(vo2.plannedDuration).toBe(4500);
    expect(vo2.description).toBe(
      '5 x 3 min @ 120%, 3 min easy\n\nCoach: Keep cadence > 95\n\nAthlete: Hard, but "good"',
    );
    expect(long).toMatchObject({
      plannedDuration: 7200,
      plannedDistance: 24000,
      description: 'Easy, conversational\nLast 20 min at marathon pace',
    });
  });

  it('leaves done-only workouts and days off to the watch history', () => {
    expect(bundle.sessions.map((s) => s.name)).not.toContain('Morning ride');
    expect(bundle.sessions.map((s) => s.name)).not.toContain('Rest');
  });

  it('gives a row the same id every time, and a different one per row', () => {
    const again = readTrainingPeaks([file('w.csv', WORKOUTS)]);
    expect(again.sessions.map((s) => s.externalId)).toEqual(
      bundle.sessions.map((s) => s.externalId),
    );
    expect(new Set(bundle.sessions.map((s) => s.externalId)).size).toBe(3);
  });

  it('reads the metrics it knows, the last value of a day winning', () => {
    expect(bundle.metrics).toEqual(
      expect.arrayContaining([
        { type: MetricType.WEIGHT, date: '2026-11-30', value: 70.9 },
        { type: MetricType.RMSSD, date: '2026-11-30', value: 62 },
        { type: MetricType.SLEEP_DURATION, date: '2026-11-30', value: 7.5 },
        { type: MetricType.HR_REST, date: '2026-11-30', value: 48 },
        { type: MetricType.WEIGHT, date: '2026-12-01', value: 67.9 },
        { type: MetricType.BODY_FAT, date: '2026-12-01', value: 7.5 },
        {
          type: MetricType.SLEEP_DEEP_DURATION,
          date: '2026-12-01',
          value: 1.38,
        },
      ]),
    );
    expect(bundle.metrics).toHaveLength(7);
  });

  it.each(['Weight Pounds', 'Weight (lbs)'])(
    'converts %s to kilograms',
    (name) => {
      const csv = `Timestamp,Type,Value\n2026-12-01 07:00:00,${name},150`;
      const result = readTrainingPeaks([file('metrics.csv', csv)]);
      expect(result.metrics).toEqual([
        {
          type: MetricType.WEIGHT,
          date: '2026-12-01',
          value: expect.closeTo(68.0388555, 6),
        },
      ]);
      expect(result.warnings).toEqual([]);
    },
  );

  it('reports what it does not know without failing', () => {
    expect(bundle.warnings).toEqual(
      expect.arrayContaining([
        {
          code: 'unknown_sport',
          where: 'export/workouts.csv:6',
          detail: 'Kayak',
        },
        { code: 'unknown_metric', where: 'export/metrics.csv', detail: 'Mood' },
      ]),
    );
    expect(bundle.unreadable).toEqual([]);
  });

  it('lists a CSV it does not recognise as unreadable, for a review', () => {
    const other = readTrainingPeaks([file('x.csv', 'Foo,Bar\n1,2')]);
    expect(other.unreadable).toEqual([
      { file: 'x.csv', reason: 'unknown_csv' },
    ]);
  });

  it('reads a file written for an import into TrainingPeaks', () => {
    const made = readTrainingPeaks([
      file(
        'plan.csv',
        [
          'Title,WorkoutType,WorkoutDescription,PlannedDuration,PlannedDistance,WorkoutDay',
          'Easy run,Run,Zone 2,0.5,6000,2026-12-17',
          'Rest,DayOff,,,,2026-12-18',
        ].join('\n'),
      ),
    ]);
    expect(made.sessions).toEqual([
      expect.objectContaining({
        date: '2026-12-17',
        name: 'Easy run',
        plannedDuration: 1800,
        plannedDistance: 6000,
      }),
    ]);
  });
});

describe('a plan in CSV', () => {
  // As a spreadsheet in Portuguese writes it: semicolons, quoted details
  const PLAN = [
    '\uFEFFData;Dia;Semana;Tipo de treino;Distância/estrutura;Detalhes',
    '2027-01-05;Terça;Semana 1;Intervalado;8 x 800 m;"Aquecimento 2 km; 8 x 800 m a 3:48/km"',
    '2027-01-06;Quarta;Semana 1;Rodagem leve;8 km;8 km leve',
    '2027-01-07;Quinta;Semana 1;Descanso;;',
    '2027-01-08;Sexta;Semana 1;Alongamento;;20 min',
  ].join('\r\n');
  const bundle = readTrainingPeaks([file('plano.csv', PLAN)]);

  it('makes a session of each row, on its day, under its name', () => {
    expect(bundle.sessions.map((s) => [s.date, s.name, s.sport])).toEqual([
      ['2027-01-05', 'Intervalado', SPORT_TYPE.RUNNING],
      ['2027-01-06', 'Rodagem leve', SPORT_TYPE.RUNNING],
      ['2027-01-08', 'Alongamento', SPORT_TYPE.OTHER],
    ]);
    expect(bundle.sessions[0].description).toBe(
      'Dia: Terça\n\nSemana: Semana 1\n\nDistância/estrutura: 8 x 800 m\n\nDetalhes: Aquecimento 2 km; 8 x 800 m a 3:48/km',
    );
    expect(bundle.unreadable).toEqual([]);
  });

  it('says which rows it could not give a sport', () => {
    expect(bundle.warnings).toEqual([
      { code: 'unknown_sport', where: 'plano.csv:5', detail: 'Alongamento' },
    ]);
  });

  it('reads a day and a number as a metric, the day first when it says so', () => {
    const report = readTrainingPeaks([
      file(
        'Fréquence cardiaque au repos-2026-12-08.csv',
        '\uFEFF,Fréquence cardiaque au repos\n11/11/2026,53\n08/12/2026,51\n30/11/2026,52',
      ),
    ]);
    expect(report.sessions).toEqual([]);
    expect(report.metrics).toEqual([
      { type: MetricType.HR_REST, date: '2026-11-11', value: 53 },
      { type: MetricType.HR_REST, date: '2026-12-08', value: 51 },
      { type: MetricType.HR_REST, date: '2026-11-30', value: 52 },
    ]);
  });

  it('leaves a day and an unknown number to a review', () => {
    const other = readTrainingPeaks([
      file('x.csv', 'Date,Steps\n2026-11-11,9000'),
    ]);
    expect(other.unreadable).toEqual([
      { file: 'x.csv', reason: 'unknown_csv' },
    ]);
  });

  it('gives the plan its one sport where a row names none', () => {
    const runs = readTrainingPeaks([
      file(
        'p.csv',
        'Date;Treino\n2027-01-05;Corrida leve\n2027-01-06;Intervalado 10 x 400 m',
      ),
    ]);
    expect(runs.sessions.map((s) => s.sport)).toEqual([
      SPORT_TYPE.RUNNING,
      SPORT_TYPE.RUNNING,
    ]);
    expect(runs.warnings).toEqual([]);
  });

  it('is read under any source without an adapter of its own', () => {
    const files = readMigration(MigrationSource.FILES, [
      file('plano.csv', PLAN),
    ]);
    expect(files.sessions).toHaveLength(3);
  });
});
