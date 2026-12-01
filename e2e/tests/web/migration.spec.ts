import { expect, test } from '@playwright/test';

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
