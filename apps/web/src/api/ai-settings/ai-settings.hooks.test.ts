// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { type AiAccessDto, AiTask } from '@openathlete/shared';

import { athleteAiTaskUsable } from './ai-settings.hooks';

describe('athleteAiTaskUsable', () => {
  it('is off, without crashing, for a task an older server does not send', () => {
    const access = {
      tasks: {},
      athleteDataSharingConsent: true,
    } as unknown as AiAccessDto;
    expect(athleteAiTaskUsable(access, AiTask.ACTIVITY_SUMMARY)).toBe(false);
  });
});
