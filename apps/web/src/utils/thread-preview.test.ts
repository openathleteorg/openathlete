import { describe, expect, it } from 'vitest';

import type { MessageThread } from '@openathlete/shared';

import { directThread, previewText, threadName } from './thread-preview';

const person = (userId: number, firstName: string, lastName: string) => ({
  userId,
  user: { firstName, lastName },
});
const thread = (title: string, ...participants: object[]) =>
  ({ title, participants }) as unknown as MessageThread;

describe('threadName', () => {
  const me = person(1, 'Ada', 'Martin');
  const coach = person(2, 'Zoe', 'Petit');

  it('names a one-to-one conversation after the other person', () => {
    expect(threadName(thread('Ada Martin, Zoe Petit', me, coach), 1)).toBe(
      'Zoe Petit',
    );
  });

  it('keeps a title someone chose, and the one of a group', () => {
    expect(threadName(thread('Marathon', me, coach), 1)).toBe('Marathon');
    expect(
      threadName(thread('Club', me, coach, person(3, 'Lou', 'Roy')), 1),
    ).toBe('Club');
  });
});

describe('directThread', () => {
  it('skips the comments on an activity and group conversations', () => {
    const me = person(1, 'Ada', 'Martin');
    const coach = person(2, 'Zoe', 'Petit');
    const activity = {
      ...thread('Long run', me, coach),
      eventActivityId: 9,
    } as MessageThread;
    const group = thread('Club', me, coach, person(3, 'Lou', 'Roy'));
    const direct = thread('Ada Martin, Zoe Petit', me, coach);
    expect(directThread([activity, group, direct], 1, 2)).toBe(direct);
    expect(directThread([activity, group], 1, 2)).toBeUndefined();
  });
});

describe('previewText', () => {
  it('reads as one line of plain text', () => {
    expect(previewText('**Bravo** !\n\n![x](y.png) [plan](http://a.b)')).toBe(
      'Bravo ! 🖼 plan',
    );
  });
});
