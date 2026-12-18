// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { captureSignupIntent, takeSignupIntent } from './signup-intent';

describe('what a website button asked the signup to lead to', () => {
  beforeEach(() => sessionStorage.clear());

  it.each(['coach', 'migration-help'])('keeps %s once', (intent) => {
    captureSignupIntent(`?utm_source=website&start=${intent}`);
    expect(takeSignupIntent()).toBe(intent);
    expect(takeSignupIntent()).toBeNull();
  });

  it('ignores what no button asks', () => {
    captureSignupIntent('?start=admin');
    expect(takeSignupIntent()).toBeNull();
  });
});
