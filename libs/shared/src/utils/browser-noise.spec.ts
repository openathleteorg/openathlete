import { describe, expect, it } from 'vitest';

import { isBrowserNoise } from './browser-noise';

const exception = (...values: string[]) => ({
  event: '$exception',
  properties: { $exception_list: values.map((value) => ({ value })) },
});

describe('isBrowserNoise', () => {
  it.each([
    'Script error.',
    'No Listener: tabs:outgoing.message.ready',
    "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
    'Error invoking postMessage: Java object is gone',
  ])('drops %s', (value) => {
    expect(isBrowserNoise(exception(value))).toBe(true);
  });

  it('keeps our errors, other events and mixed reports', () => {
    expect(isBrowserNoise(exception("Cannot read 'x' of undefined"))).toBe(
      false,
    );
    expect(isBrowserNoise(exception('Script error.', 'boom'))).toBe(false);
    expect(isBrowserNoise({ event: '$pageview' })).toBe(false);
    expect(isBrowserNoise(null)).toBe(false);
  });
});
