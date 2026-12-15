/**
 * Errors that are not ours: browser warnings with no effect, scripts from
 * another origin the browser hides ("Script error."), extensions that
 * inject code into the page (wallets, tab managers), and the bridge of an
 * Android in-app browser (Facebook, Instagram) whose host went away.
 */
const NOISE = [
  /^ResizeObserver loop/,
  /^Script error\.?$/,
  /^No Listener: tabs:/,
  /window\.ethereum/,
  /Java object is gone/,
];

type ExceptionEntry = {
  value?: string;
  stacktrace?: { frames?: { filename?: string }[] };
};

/**
 * Chrome on iOS injects its own scripts (autofill, translation) into the
 * page, and one of them overflows the stack: its frames point into the HTML
 * document, never into our bundles.
 */
function isChromeIosOverflow(
  exception: ExceptionEntry,
  browser: unknown,
): boolean {
  return (
    browser === 'Chrome iOS' &&
    /^Maximum call stack size exceeded/.test(exception.value ?? '') &&
    !exception.stacktrace?.frames?.some((frame) =>
      frame.filename?.includes('/assets/'),
    )
  );
}

/**
 * Whether a PostHog event is an exception made of such errors only: the web
 * app and the website drop these before sending.
 */
export function isBrowserNoise(
  event: { event?: string; properties?: Record<string, unknown> } | null,
): boolean {
  if (event?.event !== '$exception') return false;
  const list = event.properties?.$exception_list as
    ExceptionEntry[] | undefined;
  return (
    !!list?.length &&
    list.every(
      (exception) =>
        NOISE.some((pattern) => pattern.test(exception.value ?? '')) ||
        isChromeIosOverflow(exception, event.properties?.$browser),
    )
  );
}
