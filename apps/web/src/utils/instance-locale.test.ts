// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { instanceDefaultLocale } from './instance-locale';

describe('instance default locale', () => {
  afterEach(() => document.head.replaceChildren());

  it('reads a supported runtime configuration', () => {
    document.head.innerHTML =
      '<meta name="openathlete-default-locale" content="es">';
    expect(instanceDefaultLocale(document)).toBe('es');
  });

  it('allows the English base fallback when configuration is absent', () => {
    expect(instanceDefaultLocale(document)).toBeUndefined();
  });

  it.each([
    'sv',
    '',
    '%VITE_APP_DEFAULT_LOCALE%',
    '__OPENATHLETE_DEFAULT_LOCALE__',
  ])('ignores unavailable configuration %s', (value) => {
    const meta = document.createElement('meta');
    meta.name = 'openathlete-default-locale';
    meta.content = value;
    document.head.append(meta);
    expect(instanceDefaultLocale(document)).toBeUndefined();
  });
});
