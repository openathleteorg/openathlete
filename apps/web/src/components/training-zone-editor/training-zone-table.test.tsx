// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE, TRAINING_ZONE_TYPE } from '@openathlete/shared';

import { TrainingZoneTable } from './training-zone-table';

// Every message renders as its key, followed by its parameters.
// Rendered without the app's query client: the user reads metric units
vi.mock('@/hooks/use-units', async () => {
  const { unitsFor } = await import('@/utils/units');
  return { useUnits: () => unitsFor('METRIC') };
});

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: Record<string, string>) =>
        [String(key), ...Object.values(params ?? {})].join(' '),
    },
  ),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const zones = (type: TRAINING_ZONE_TYPE, sports: string[]) =>
  ['Zone 0', 'Zone 1'].map((name, index) => ({
    trainingZoneId: index + 1,
    athleteId: 1,
    index,
    type,
    name,
    description: '',
    color: '#22C55E',
    values: [{ min: index * 100, max: index * 100 + 99, sports }],
  }));

describe('TrainingZoneTable', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (items: ReturnType<typeof zones>) =>
    act(() => root.render(<TrainingZoneTable zones={items as never} />));
  const headings = () =>
    [...container.querySelectorAll('h3')].map((item) => item.textContent);
  const rows = () =>
    [...container.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    );

  it('shows zones by name, the maximum heart rate without "or more"', async () => {
    await render(zones(TRAINING_ZONE_TYPE.HEARTRATE, ['RUNNING']));
    expect(rows().map((cells) => cells.slice(0, 4))).toEqual([
      ['Zone 0', '', '0', '99'],
      ['Zone 1', '', '100', '199'],
    ]);
  });

  it('keeps "or more" on the last power zone', async () => {
    await render(zones(TRAINING_ZONE_TYPE.POWER, ['CYCLING']));
    expect(rows()[1][3]).toBe('199+');
  });

  it('does not reorder the sports of the zones it shows', async () => {
    const items = zones(TRAINING_ZONE_TYPE.HEARTRATE, ['RUNNING', 'CYCLING']);
    await render(items);
    expect(items[0].values[0].sports).toEqual(['RUNNING', 'CYCLING']);
  });

  it('heads zones with every sport "All sports", in any order', async () => {
    const all = Object.values(SPORT_TYPE);
    await render(zones(TRAINING_ZONE_TYPE.HEARTRATE, [...all].reverse()));
    expect(headings()).toEqual(['all_sports']);
  });

  it('names only the sports missing from an almost complete list', async () => {
    const sports = Object.values(SPORT_TYPE).filter(
      (sport) => sport !== SPORT_TYPE.MOBILITY && sport !== SPORT_TYPE.YOGA,
    );
    await render(zones(TRAINING_ZONE_TYPE.HEARTRATE, sports));
    expect(headings()).toEqual([
      'all_sports_except sport_yoga, sport_mobility',
    ]);
  });

  it('lists the sports of a specific selection', async () => {
    await render(zones(TRAINING_ZONE_TYPE.PACE, ['TRAIL_RUNNING', 'RUNNING']));
    expect(headings()).toEqual(['sport_running, sport_trail_running']);
  });

  it('shows pace bounds as m:ss in metric units', async () => {
    await render(
      zones(TRAINING_ZONE_TYPE.PACE, ['RUNNING']).map((zone) => ({
        ...zone,
        values: [{ min: 10.5333, max: 6.8, sports: ['RUNNING'] }],
      })),
    );
    expect(rows()[0].slice(2, 4)).toEqual(['10:32', '6:48']);
  });
});
