import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ActivityStream } from '@openathlete/shared';

import { compressActivityStream } from './activity-stream';

/**
 * scripts/training-check-false-alarms.mjs reads streams straight from the
 * database, where they are compressed, with its own copy of the reading. It
 * is an ES module, which Jest does not load: a Node process runs it.
 */
const script = pathToFileURL(
  join(__dirname, '../../../../scripts/training-check-false-alarms.mjs'),
).href;

/**
 * Runs the script's own reading from a file of its own: started with `-e` or
 * from standard input, the script would take itself for the program to run.
 */
const runScript = (input: unknown) => {
  const folder = mkdtempSync(join(tmpdir(), 'training-check-'));
  const runner = join(folder, 'runner.mjs');
  writeFileSync(
    runner,
    `import { profile, readStream } from ${JSON.stringify(script)};
     let text = '';
     for await (const chunk of process.stdin) text += chunk;
     const { stored, recorded } = JSON.parse(text);
     const read = readStream(stored);
     console.log(JSON.stringify({
       read,
       fromStored: profile(read),
       fromRecorded: profile(recorded),
     }));`,
  );
  try {
    return JSON.parse(
      execFileSync(process.execPath, [runner], {
        input: JSON.stringify(input),
        encoding: 'utf8',
      }),
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

/** Forty minutes on the flat at 1 Hz, with a pause and a steady heart rate */
const flatRun = (): ActivityStream => {
  const stream = {
    time: [] as number[],
    distance: [] as number[],
    altitude: [] as number[],
    heartrate: [] as number[],
    watts: [] as number[],
  };
  let distance = 0;
  for (let second = 0; second < 2400; second++) {
    // A pause of a minute leaves a hole in the seconds
    stream.time.push(second < 1200 ? second : second + 60);
    const speed = 2.8 + 0.4 * Math.sin(second / 200);
    distance += speed;
    stream.distance.push(Math.round(distance * 10) / 10);
    stream.altitude.push(500);
    stream.heartrate.push(Math.round(125 + (speed - 2.8) * 40));
    stream.watts.push(Math.round(speed * 100));
  }
  return stream as ActivityStream;
};

describe('training check script', () => {
  it('reads a stream as the database stores it', () => {
    const recorded = flatRun();
    const stored = compressActivityStream(recorded);
    // The point of the test: seconds and altitude are stored as a few runs
    expect(stored.time!.length).toBeLessThan(10);
    expect(stored.altitude!.length).toBe(1);

    const result = runScript({ stored, recorded });

    expect(result.read).toEqual(recorded);
    expect(result.fromStored).not.toBeNull();
    expect(result.fromStored.speed.length).toBeGreaterThan(0);
    expect(result.fromStored.power.length).toBeGreaterThan(0);
    expect(result.fromStored).toEqual(result.fromRecorded);
  });

  it('leaves out the channels a run does not have', () => {
    const { time, distance, heartrate } = flatRun();
    const stored = compressActivityStream({
      time,
      distance,
      heartrate,
    } as ActivityStream);

    const result = runScript({
      stored,
      recorded: { time, distance, heartrate },
    });

    expect(Object.keys(result.read).sort()).toEqual([
      'distance',
      'heartrate',
      'time',
    ]);
  });

  it('leaves out the stretches where the altitude dropped out', () => {
    const recorded = flatRun();
    recorded.altitude = recorded.altitude!.map((altitude, i) =>
      i >= 600 && i < 1000 ? null : altitude,
    );
    const stored = compressActivityStream(recorded);

    const result = runScript({ stored, recorded });
    const whole = runScript({ stored, recorded: flatRun() }).fromRecorded;

    const seconds = (bands: [number, number, number][]) =>
      bands.reduce((sum, [, duration]) => sum + duration, 0);
    expect(result.read).toEqual(recorded);
    expect(seconds(result.fromStored.speed)).toBeGreaterThan(0);
    expect(seconds(result.fromStored.speed)).toBeLessThan(
      seconds(whole.speed) - 300,
    );
  });
});
