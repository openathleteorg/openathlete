import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const SRC = join(__dirname, '../..');

/**
 * The only screens that may touch menstrual data, as on the API. It must not
 * reach analytics, the offline copy or a screen others see: code that newly
 * needs it is added here, on purpose and in review.
 */
const ALLOWED = [
  'components/calendar/calendar-body.tsx',
  'components/calendar/calendar-day-actions.tsx',
  'components/calendar/calendar-day.tsx',
  'components/calendar/calendar-mobile-day.tsx',
  'components/calendar/calendar-mobile-list.tsx',
  'components/calendar/calendar-week-view.tsx',
  'components/calendar/calendar.tsx',
  'components/calendar/types/calendar-context.ts',
  'views/dashboard/settings-view/profile-tab.tsx',
];
const OWN = /^(api|components)\/menstrual-cycle\//;

it('uses menstrual data only where it is allowed', () => {
  const users = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter(
      (file) =>
        file.isFile() &&
        /\.tsx?$/.test(file.name) &&
        !/\.test\.tsx?$/.test(file.name),
    )
    .map((file) => join(file.parentPath, file.name))
    .map((path) => ({ path, name: relative(SRC, path).replaceAll('\\', '/') }))
    .filter(({ name }) => !name.startsWith('paraglide/') && !OWN.test(name))
    .filter(({ path }) => /menstrual/i.test(readFileSync(path, 'utf8')))
    .map(({ name }) => name)
    .sort();

  expect(users).toEqual(ALLOWED);
});
