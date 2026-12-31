import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import { PeriodSportIcons } from './period-sport-icons';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (values?: object) =>
        [String(key), ...Object.values(values ?? {})].join(' '),
    },
  ),
}));

const render = (allowedSports: SPORT_TYPE[]) =>
  renderToStaticMarkup(<PeriodSportIcons cycle={{ allowedSports }} max={2} />);
const icons = (html: string) => html.match(/<img/g)?.length ?? 0;

describe('PeriodSportIcons', () => {
  it('shows nothing for a period without training', () => {
    expect(render([])).toBe('');
  });

  it('shows an icon per sport and names them', () => {
    const html = render([SPORT_TYPE.RUNNING, SPORT_TYPE.SWIMMING]);
    expect(icons(html)).toBe(2);
    expect(html).toContain('aria-label="cycle_possible_sports ');
    expect(html).not.toContain('>+');
  });

  it('counts the sports that do not fit', () => {
    const html = render([
      SPORT_TYPE.RUNNING,
      SPORT_TYPE.SWIMMING,
      SPORT_TYPE.CYCLING,
      SPORT_TYPE.HIKING,
    ]);
    expect(icons(html)).toBe(2);
    expect(html).toContain('+2');
  });
});
