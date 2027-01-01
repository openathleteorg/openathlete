import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '../../..');

/**
 * The only code that may touch menstrual data. MCP clients never get it, and
 * it must not reach logs, analytics, push or emails: code that newly needs
 * it is added here, on purpose and in review.
 */
const ALLOWED = [
  'modules/auth/services/account-deletion.fixture.ts',
  'modules/auth/services/account-deletion.service.ts',
  'modules/auth/services/account-export.service.ts',
  'modules/auth/services/casl-ability.factory.ts',
  'modules/club/club-access.ts',
  'modules/core/controllers/menstrual-cycle.controller.ts',
  'modules/core/core.module.ts',
  'modules/core/services/menstrual-cycle.service.ts',
];

describe('menstrual data', () => {
  it('is only used where it is allowed', () => {
    const users = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter(
        (file) =>
          file.isFile() &&
          /\.tsx?$/.test(file.name) &&
          !/spec\.ts$/.test(file.name),
      )
      .map((file) => join(file.parentPath ?? file.path, file.name))
      .filter((path) => /menstrual/i.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC, path).replaceAll('\\', '/'))
      .sort();

    expect(users).toEqual(ALLOWED);
  });
});
