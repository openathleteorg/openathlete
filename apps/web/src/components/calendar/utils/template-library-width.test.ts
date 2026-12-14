// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TEMPLATE_LIBRARY_DEFAULT_WIDTH,
  TEMPLATE_LIBRARY_MAX_WIDTH,
  TEMPLATE_LIBRARY_MIN_WIDTH,
  TEMPLATE_LIBRARY_WIDTH_KEY,
  clampTemplateLibraryWidth,
  readTemplateLibraryWidth,
  writeTemplateLibraryWidth,
} from './template-library-width';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('clampTemplateLibraryWidth', () => {
  it('keeps a width between the bounds', () => {
    expect(clampTemplateLibraryWidth(400, 1920)).toBe(400);
    expect(clampTemplateLibraryWidth(100, 1920)).toBe(
      TEMPLATE_LIBRARY_MIN_WIDTH,
    );
    expect(clampTemplateLibraryWidth(2000, 1920)).toBe(
      TEMPLATE_LIBRARY_MAX_WIDTH,
    );
  });

  it('leaves the calendar at least half of a narrow window', () => {
    expect(clampTemplateLibraryWidth(600, 1000)).toBe(500);
  });

  it('never goes under the minimum, even in a tiny window', () => {
    expect(clampTemplateLibraryWidth(600, 300)).toBe(
      TEMPLATE_LIBRARY_MIN_WIDTH,
    );
  });

  it('falls back to the default for a width that is not a number', () => {
    expect(clampTemplateLibraryWidth(Number.NaN, 1920)).toBe(
      TEMPLATE_LIBRARY_DEFAULT_WIDTH,
    );
  });

  it('rounds to whole pixels', () => {
    expect(clampTemplateLibraryWidth(400.6, 1920)).toBe(401);
  });
});

describe('template library width storage', () => {
  it('opens at the default width without a saved one', () => {
    expect(readTemplateLibraryWidth()).toBe(TEMPLATE_LIBRARY_DEFAULT_WIDTH);
  });

  it('remembers the width the viewer chose', () => {
    writeTemplateLibraryWidth(480);
    expect(localStorage.getItem(TEMPLATE_LIBRARY_WIDTH_KEY)).toBe('480');
    expect(readTemplateLibraryWidth()).toBe(480);
  });

  it('forgets the width once back to the default', () => {
    writeTemplateLibraryWidth(480);
    writeTemplateLibraryWidth(TEMPLATE_LIBRARY_DEFAULT_WIDTH);
    expect(localStorage.getItem(TEMPLATE_LIBRARY_WIDTH_KEY)).toBeNull();
  });

  it('ignores a corrupted value', () => {
    localStorage.setItem(TEMPLATE_LIBRARY_WIDTH_KEY, 'wide');
    expect(readTemplateLibraryWidth()).toBe(TEMPLATE_LIBRARY_DEFAULT_WIDTH);
  });

  it('works without storage, as in a private window', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(readTemplateLibraryWidth()).toBe(TEMPLATE_LIBRARY_DEFAULT_WIDTH);
    expect(() => writeTemplateLibraryWidth(480)).not.toThrow();
  });
});
