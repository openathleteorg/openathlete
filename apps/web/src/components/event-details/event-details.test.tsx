// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EVENT_TYPE } from '@openathlete/shared';

import { EventDetails } from './event-details';

const stubs = vi.hoisted(() => ({
  onDraft: (() => {}) as (draft: string) => void,
  arranging: false,
}));
vi.mock('@/api/event', () => ({
  useGetEventQuery: (eventId: number) => ({
    data: { eventId, type: EVENT_TYPE.ACTIVITY },
  }),
}));
vi.mock('@/contexts/space', () => ({
  useSpaceContext: () => ({ space: 'ATHLETE' }),
}));
vi.mock('./activity-details', () => ({
  // The page drops the comments while it is arranged
  ActivityDetails: ({ comments }: { comments: React.ReactNode }) =>
    stubs.arranging ? null : comments,
}));
vi.mock('./event-comments', () => ({
  EventComments: (props: { draft: string; onDraft: (d: string) => void }) => {
    stubs.onDraft = props.onDraft;
    return <p data-draft>{props.draft}</p>;
  },
}));
vi.mock('./training-competition-details', () => ({
  TrainingCompetitionDetails: () => null,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('EventDetails', () => {
  let container: HTMLDivElement;
  let root: Root;
  const show = (eventId: number) =>
    act(() => root.render(<EventDetails key={eventId} eventId={eventId} />));
  const draft = () => container.querySelector('[data-draft]')?.textContent;

  beforeEach(() => {
    stubs.arranging = false;
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  it('keeps a half-written comment while the page is arranged', () => {
    show(7);
    act(() => stubs.onDraft('Good run'));
    stubs.arranging = true;
    show(7);
    expect(draft()).toBeUndefined();
    stubs.arranging = false;
    show(7);
    expect(draft()).toBe('Good run');
  });
});
