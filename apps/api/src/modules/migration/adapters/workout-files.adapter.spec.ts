import AdmZip from 'adm-zip';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SPORT_TYPE } from '@openathlete/shared';

import { expandFiles } from '../archive';
import { plannedSeconds } from '../bundle';
import { readWorkoutFiles } from './workout-files.adapter';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

const ZWO = (name: string) => `<workout_file><name>${name}</name>
  <sportType>bike</sportType>
  <workout><Ramp Duration="300" PowerLow="0.5" PowerHigh="0.7"/>
  <SteadyState Duration="600" Power="0.9"/></workout></workout_file>`;

const MRC = `[COURSE HEADER]
MINUTES PERCENT
[END COURSE HEADER]
[COURSE DATA]
0 50
10 50
[END COURSE DATA]`;

describe('readWorkoutFiles', () => {
  it("plans a file's template for its workout's length (#230)", () => {
    const bundle = readWorkoutFiles(
      expandFiles([{ path: 'sst.zwo', bytes: Buffer.from(ZWO('SST')) }]),
    );
    const [template] = bundle.templates;

    expect(template.plannedDuration ?? null).toBeNull();
    expect(plannedSeconds(template)).toBe(900);
    expect(plannedSeconds({ ...template, plannedDuration: 1200.4 })).toBe(1200);
  });

  it('turns a library zip into folders and templates, keeping its tree', () => {
    const archive = new AdmZip();
    archive.addFile('Threshold/Bike/sst.zwo', Buffer.from(ZWO('SST')));
    archive.addFile('Threshold/easy.mrc', Buffer.from(MRC));
    archive.addFile('root.zwo', Buffer.from(ZWO('Root')));
    archive.addFile('notes.txt', Buffer.from('hello'));
    archive.addFile('Threshold/broken.zwo', Buffer.from('<gpx/>'));

    const bundle = readWorkoutFiles(
      expandFiles([{ path: 'library.zip', bytes: archive.toBuffer() }]),
    );

    expect(bundle.folders).toEqual([
      {
        externalId: 'folder:Threshold',
        name: 'Threshold',
        parentExternalId: null,
      },
      {
        externalId: 'folder:Threshold/Bike',
        name: 'Bike',
        parentExternalId: 'folder:Threshold',
      },
    ]);
    const byName = Object.fromEntries(bundle.templates.map((t) => [t.name, t]));
    expect(byName.SST.folderExternalId).toBe('folder:Threshold/Bike');
    expect(byName.SST.sport).toBe(SPORT_TYPE.CYCLING);
    expect(byName.SST.steps).toHaveLength(2);
    // An MRC has no name of its own: the file's
    expect(byName.easy.folderExternalId).toBe('folder:Threshold');
    expect(byName.Root.folderExternalId).toBeNull();

    // The notes are left out; a broken workout goes to review
    expect(bundle.unreadable).toEqual([
      { file: 'library.zip/Threshold/broken.zwo', reason: 'not_this_format' },
    ]);
    expect(bundle.warnings).toHaveLength(2);
    expect(bundle.warnings).toEqual(
      expect.arrayContaining([
        {
          code: 'ramp_as_range',
          detail: 'ramp 0.5-0.7',
          where: 'library.zip/Threshold/Bike/sst.zwo',
        },
        {
          code: 'ramp_as_range',
          detail: 'ramp 0.5-0.7',
          where: 'library.zip/root.zwo',
        },
      ]),
    );
  });

  it('gives the same file the same id, so it is imported once', () => {
    const read = () =>
      readWorkoutFiles([{ path: 'a.zwo', bytes: Buffer.from(ZWO('A')) }]);
    expect(read().templates[0].externalId).toBe(read().templates[0].externalId);
  });

  it('sends recorded activities to the history, not the library', () => {
    const fixture = (name: string) =>
      readFileSync(join(__dirname, '../../../../../../e2e/fixtures', name));
    const bundle = readWorkoutFiles(
      expandFiles([
        { path: 'run.fit', bytes: fixture('synthetic-run.fit') },
        { path: 'run.gpx', bytes: fixture('synthetic-run.gpx') },
        { path: 'sst.zwo', bytes: Buffer.from(ZWO('SST')) },
      ]),
    );
    expect(bundle.activities.map((a) => [a.path, a.format])).toEqual([
      ['run.fit', 'FIT'],
      ['run.gpx', 'GPX'],
    ]);
    expect(bundle.templates.map((t) => t.name)).toEqual(['SST']);
    expect(bundle.unreadable).toEqual([]);
  });
  it('leaves the notes and pictures of a zip out, without a review', () => {
    const bundle = readWorkoutFiles([
      { path: 'export.zip/README_OpenAthlete.txt', bytes: Buffer.from('hi') },
      { path: 'export.zip/plan.pdf', bytes: Buffer.from('%PDF') },
      { path: 'export.zip/notes.xlsx', bytes: Buffer.from('?') },
    ]);
    expect(bundle.unreadable).toEqual([
      { file: 'export.zip/notes.xlsx', reason: 'unsupported_type' },
    ]);
  });

  it("plans the calendar of a Garmin Connect export on its workouts' files", () => {
    const calendar = (entries: object[]) =>
      Buffer.from(
        JSON.stringify([{ workoutList: [], workoutScheduleList: entries }]),
      );
    const bundle = readWorkoutFiles([
      { path: 'g.zip/Velo/1_SST_42.zwo', bytes: Buffer.from(ZWO('SST')) },
      {
        path: 'g.zip/workout.json',
        bytes: calendar([
          {
            workoutScheduleId: 7,
            workoutId: 42,
            workoutName: 'SST',
            calendarDate: '2026-12-27',
          },
          { workoutScheduleId: 8, workoutId: 99, calendarDate: '2026-12-28' },
        ]),
      },
    ]);
    expect(bundle.sessions).toEqual([
      expect.objectContaining({
        externalId: 'garmin-schedule:7',
        date: '2026-12-27',
        name: 'SST',
        sport: SPORT_TYPE.CYCLING,
        steps: bundle.templates[0].steps,
      }),
    ]);
    expect(bundle.unreadable).toEqual([]);

    // Alone, without the workouts as files, the calendar is not read
    const alone = readWorkoutFiles([
      {
        path: 'workout.json',
        bytes: calendar([{ workoutId: 42, calendarDate: '2026-12-27' }]),
      },
    ]);
    expect(alone.unreadable).toEqual([
      { file: 'workout.json', reason: 'unsupported_type' },
    ]);
  });

  it('plans a workout file named with its day on that day', () => {
    const bundle = readWorkoutFiles([
      { path: 'jan.zip/2027-01-04_Easy.zwo', bytes: Buffer.from(ZWO('Easy')) },
      { path: 'jan.zip/2027-01-11_Easy.zwo', bytes: Buffer.from(ZWO('Easy')) },
      {
        path: 'Nolio - 45--Recovery - 2027 01 02.zwo',
        bytes: Buffer.from(ZWO('Recovery')),
      },
      { path: 'sst_2027-13-40.zwo', bytes: Buffer.from(ZWO('SST')) },
    ]);
    expect(bundle.sessions.map((s) => [s.date, s.name])).toEqual([
      ['2027-01-04', 'Easy'],
      ['2027-01-11', 'Easy'],
      ['2027-01-02', 'Recovery'],
    ]);
    // The same workout on two days is two sessions
    expect(new Set(bundle.sessions.map((s) => s.externalId)).size).toBe(3);
    expect(bundle.templates.map((t) => t.name)).toEqual(['SST']);
    expect(bundle.folders).toEqual([]);
  });
});
