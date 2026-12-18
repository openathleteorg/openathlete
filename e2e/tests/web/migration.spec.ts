import { expect, test } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, gzipSync } from 'node:zlib';

// Workout files as Zwift and TrainingPeaks write them, made up for the
// test. A name unique to the run gives new files, as the import skips
// files it already imported.
function workoutFiles(run: string) {
  const zwo = `<workout_file><name>E2E sweet spot ${run}</name>
    <sportType>bike</sportType>
    <workout>
      <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
      <IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.9" OffPower="0.55"/>
      <Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/>
    </workout></workout_file>`;
  const mrc = [
    '[COURSE HEADER]',
    `DESCRIPTION = E2E over-unders ${run}`,
    'MINUTES PERCENT',
    '[END COURSE HEADER]',
    '[COURSE DATA]',
    '0 50',
    '10 50',
    '10 95',
    '15 95',
    '[END COURSE DATA]',
  ].join('\r\n');
  return [
    {
      name: 'sweet-spot.zwo',
      mimeType: 'application/xml',
      buffer: Buffer.from(zwo),
    },
    {
      name: 'over-unders.mrc',
      mimeType: 'text/plain',
      buffer: Buffer.from(mrc),
    },
  ];
}

test('imports workout files into the library, then undoes it', async ({
  page,
}) => {
  const run = Date.now().toString(36);
  await page.goto('/dashboard/migration');

  await page.locator('[data-migration-source="FILES"]').click();
  await page.getByRole('button', { name: 'Next' }).click();
  // A coach chooses where it goes; the default suits workout files
  const target = page.locator('[data-migration-target]');
  if (await target.isVisible()) {
    await page.getByRole('button', { name: 'Next' }).click();
  }

  await page.locator('[data-migration-files]').setInputFiles(workoutFiles(run));
  // A self-hosted instance has no team to hand the export to
  await expect(page.locator('[data-migration-hand-over]')).toHaveCount(0);
  await page.locator('[data-migration-submit]').click();

  // Read by the worker in the background, then previewed
  const ready = page.locator('[data-migration-import="READY"]');
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-migration-preview]')).toBeVisible();
  // The ramps of the .zwo became ranges, and the preview says so
  await expect(page.locator('[data-migration-warnings]')).toBeVisible();

  await page.locator('[data-migration-confirm]').click();
  await expect(page.locator('[data-migration-import="DONE"]')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('[data-migration-report]')).toBeVisible();

  await page.locator('[data-migration-undo]').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Undo the import' })
    .click();
  await expect(page.locator('[data-migration-import="UNDONE"]')).toBeVisible({
    timeout: 60_000,
  });
});

test('refuses an upload without files before sending it', async ({ page }) => {
  await page.goto('/dashboard/migration');
  await page.locator('[data-migration-source="TRAININGPEAKS"]').click();
  await page.getByRole('button', { name: 'Next' }).click();
  const target = page.locator('[data-migration-target]');
  if (await target.isVisible()) {
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await page.locator('[data-migration-submit]').click();
  // Nothing was queued: no import in progress appears
  await expect(page.locator('[data-migration-import]')).toHaveCount(0);
});

/** A zip of stored (uncompressed) entries: all a Strava archive needs here */
function zip(entries: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(entries)) {
    const fileName = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fileName, data);
    centrals.push(central, fileName);
    offset += local.length + fileName.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

test('imports the activities of a Strava archive, then undoes it', async ({
  page,
}) => {
  // The synthetic run, moved to a day no other test uses
  const tcx = readFileSync(
    join(import.meta.dirname, '../../fixtures/synthetic-run.tcx'),
    'utf8',
  ).replaceAll('2024-05-03', '2023-02-14');
  const archive = zip({
    'activities.csv': Buffer.from(
      'Activity ID,Activity Name,Activity Type,Activity Description,Filename\n' +
        '9001,E2E Strava run,Run,From the archive,activities/9001.tcx.gz\n',
    ),
    'activities/9001.tcx.gz': gzipSync(tcx),
    'profile.csv': Buffer.from('Athlete ID\n1\n'),
  });

  await page.goto('/dashboard/migration');
  await page.locator('[data-migration-source="STRAVA"]').click();
  await page.getByRole('button', { name: 'Next' }).click();
  const target = page.locator('[data-migration-target]');
  if (await target.isVisible()) {
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await page.locator('[data-migration-files]').setInputFiles({
    name: 'export_9001.zip',
    mimeType: 'application/zip',
    buffer: archive,
  });
  await page.locator('[data-migration-submit]').click();

  await expect(page.locator('[data-migration-import="READY"]')).toBeVisible({
    timeout: 60_000,
  });
  await page.locator('[data-migration-confirm]').click();
  await expect(page.locator('[data-migration-import="DONE"]')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('[data-migration-report]')).toBeVisible();

  await page.locator('[data-migration-undo]').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Undo the import' })
    .click();
  await expect(page.locator('[data-migration-import="UNDONE"]')).toBeVisible({
    timeout: 60_000,
  });
});

test('recognises an unzipped Strava export dropped on the first step', async ({
  page,
}) => {
  const tcx = readFileSync(
    join(import.meta.dirname, '../../fixtures/synthetic-run.tcx'),
    'utf8',
  ).replaceAll('2024-05-03', '2023-02-15');
  // The folder a Mac leaves after a double click on the archive
  const folder = join(mkdtempSync(join(tmpdir(), 'oa-e2e-')), 'export_9002');
  mkdirSync(join(folder, 'activities'), { recursive: true });
  writeFileSync(
    join(folder, 'activities.csv'),
    'Activity ID,Activity Name,Activity Type,Activity Description,Filename\n' +
      '9002,E2E Strava folder run,Run,From a folder,activities/9002.tcx.gz\n',
  );
  writeFileSync(join(folder, 'activities/9002.tcx.gz'), gzipSync(tcx));
  writeFileSync(join(folder, 'profile.csv'), 'Athlete ID\n1\n');

  await page.goto('/dashboard/migration');
  // No platform to choose: the folder goes straight on
  await page.locator('[data-migration-folder]').setInputFiles(folder);
  const target = page.locator('[data-migration-target]');
  if (await target.isVisible()) {
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await expect(page.getByText('export_9002 (folder, 3 files)')).toBeVisible();
  await page.locator('[data-migration-submit]').click();

  await expect(page.locator('[data-migration-import="READY"]')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('[data-migration-import="READY"]')).toContainText(
    'Strava',
  );
  await page.locator('[data-migration-confirm]').click();
  await expect(page.locator('[data-migration-import="DONE"]')).toBeVisible({
    timeout: 60_000,
  });
  await page.locator('[data-migration-undo]').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Undo the import' })
    .click();
  await expect(page.locator('[data-migration-import="UNDONE"]')).toBeVisible({
    timeout: 60_000,
  });
});
