// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EVENT_TYPE, EventTemplate, SPORT_TYPE } from '@openathlete/shared';

import { DraggableTemplate } from './draggable-template';

vi.mock('@/api/event-template', () => ({
  useDeleteEventTemplateMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-units', () => ({
  useUnits: () => ({ formatDist: String, distanceLabel: 'km' }),
}));
// Every message renders as its key
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const template = {
  eventTemplateId: 3,
  event: {
    type: EVENT_TYPE.TRAINING,
    sport: SPORT_TYPE.RUNNING,
    name: 'Long run with progressive tempo finish',
    objectives: ['ENDURANCE', 'CLIMBING'],
  },
} as EventTemplate;

describe('DraggableTemplate', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const nameOf = (selector: string) =>
    container.querySelector(selector)?.getAttribute('aria-label');

  it.each([
    ['in the template dialog', true],
    ['in the library panel', false],
  ])('names its icon buttons %s', (_where, showUseButton) => {
    act(() =>
      root.render(
        <DraggableTemplate
          template={template}
          onCreate={vi.fn()}
          onEdit={vi.fn()}
          showUseButton={showUseButton}
        />,
      ),
    );

    expect(
      container.querySelector('[aria-label="session_objectives"]')?.textContent,
    ).toBe('objective_endurance · objective_climbing');
    expect(nameOf('button[data-template-drag]')).toBe('builder_drag');
    expect(nameOf('button[data-template-edit]')).toBe('edit_template');
    expect(nameOf('button[data-template-delete]')).toBe('delete_template');
  });
});
