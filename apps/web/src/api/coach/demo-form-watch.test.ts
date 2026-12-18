import { describe, expect, it } from 'vitest';

import { DEMO_FORM_SETTLED, nextDemoFormWatch } from './demo-form-watch';

const demo = (form: unknown) => [{ demo: true, form }, { form: null }];

describe('nextDemoFormWatch', () => {
  it('leaves a dashboard without a demo athlete, or with a computed one, alone', () => {
    expect(nextDemoFormWatch(DEMO_FORM_SETTLED, [{ form: null }]).pending).toBe(
      false,
    );
    expect(
      nextDemoFormWatch(DEMO_FORM_SETTLED, demo({ ctl: 40 })).pending,
    ).toBe(false);
  });

  it('asks again from the empty form until two answers agree', () => {
    let watch = nextDemoFormWatch(DEMO_FORM_SETTLED, demo(null));
    expect(watch.pending).toBe(true);
    // A partial form is not the end: the jobs are still running
    watch = nextDemoFormWatch(watch, demo({ ctl: 1 }));
    expect(watch.pending).toBe(true);
    watch = nextDemoFormWatch(watch, demo({ ctl: 40 }));
    expect(watch.pending).toBe(true);
    watch = nextDemoFormWatch(watch, demo({ ctl: 40 }));
    expect(watch.pending).toBe(false);
  });

  it('gives up after a minute when the form never comes', () => {
    let watch = DEMO_FORM_SETTLED;
    for (let i = 0; i < 20; i++) watch = nextDemoFormWatch(watch, demo(null));
    expect(watch.pending).toBe(true);
    expect(nextDemoFormWatch(watch, demo(null)).pending).toBe(false);
  });
});
