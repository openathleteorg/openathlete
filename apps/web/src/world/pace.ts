/**
 * Long work done in short turns, so the page stays alive under it: the
 * loading screen's logo and bar go on, a click is heard.
 */

/** Lets the browser draw and hear what it has to, then goes on */
export const breath = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });

/**
 * A pause to call often and cheaply: it only gives way once `budgetMs` of
 * work have gone by since the last time it did
 */
export function pacer(budgetMs = 12) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < budgetMs) return;
    await breath();
    since = performance.now();
  };
}

export type Pace = ReturnType<typeof pacer>;

/** No pause at all: for tests, and where nothing waits to be drawn */
export const unpaced: Pace = () => Promise.resolve();
