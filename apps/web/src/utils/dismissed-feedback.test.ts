// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { dismissFeedback, dismissedFeedback } from './dismissed-feedback';

describe('dismissed feedback', () => {
  beforeEach(() => localStorage.clear());

  it('remembers a closed dialog across visits', () => {
    dismissFeedback(12);
    dismissFeedback(13);
    expect([...dismissedFeedback()]).toEqual([12, 13]);
  });

  it('starts empty from an unreadable value', () => {
    localStorage.setItem('dismissed_activity_feedback', '{');
    expect(dismissedFeedback().size).toBe(0);
  });
});
