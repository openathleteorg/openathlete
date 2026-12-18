import { ActivityImportedEvent } from 'src/events';

import { ActivityPushNotificationListener } from './activity-push-notification.listener';

// Jest cannot load Mastra's ESM, which the ai module pulls in
jest.mock('src/modules/ai', () => ({ AiModelResolverService: class {} }));

const news = {
  record: {
    family: 'RUN',
    type: 'SPEED',
    distance: 5000,
    duration: null,
    value: 1450,
    previous: 1480,
  },
};

function setup(opts: { news: boolean; pushToken: string | null }) {
  const push = { sendPushNotification: jest.fn(async () => undefined) };
  const records = {
    newsOf: jest.fn(async () => (opts.news ? news : null)),
    sendEmail: jest.fn(async () => undefined),
    reportSent: jest.fn(async () => undefined),
  };
  const prisma = {
    eventActivity: {
      findUnique: jest.fn(async () => ({
        feedbackQuestions: [],
        event: {
          athleteId: 7,
          athlete: {
            user: { userId: 3, language: 'FR', pushToken: opts.pushToken },
          },
        },
      })),
    },
    athleteSettings: { findUnique: jest.fn(async () => null) },
  };
  const listener = new ActivityPushNotificationListener(
    prisma as never,
    push as never,
    { tryResolveForAthlete: jest.fn(async () => null) } as never,
    records as never,
  );
  return { listener, push, records };
}

const imported = (bulkImport = false) =>
  ({
    payload: { eventActivityId: 11, eventId: 5, bulkImport },
  }) as ActivityImportedEvent;

async function run(
  listener: ActivityPushNotificationListener,
  event = imported(),
) {
  const done = listener.handleActivityImported(event);
  await jest.advanceTimersByTimeAsync(2000);
  await done;
}

describe('ActivityPushNotificationListener', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('tells a record in the one push and by email', async () => {
    const { listener, push, records } = setup({ news: true, pushToken: 't' });
    await run(listener);
    expect(records.sendEmail).toHaveBeenCalledTimes(1);
    expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
    expect(push.sendPushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('5 km'),
        body: expect.stringContaining('24:40'),
      }),
    );
    expect(records.reportSent).toHaveBeenCalledWith(3, news, 'push');
  });

  it('emails the record to someone without the app', async () => {
    const { listener, push, records } = setup({ news: true, pushToken: null });
    await run(listener);
    expect(records.sendEmail).toHaveBeenCalledTimes(1);
    expect(push.sendPushNotification).not.toHaveBeenCalled();
    expect(records.reportSent).not.toHaveBeenCalled();
  });

  it('keeps the usual push without a record', async () => {
    const { listener, push, records } = setup({ news: false, pushToken: 't' });
    await run(listener);
    expect(records.sendEmail).not.toHaveBeenCalled();
    expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
    expect(records.reportSent).not.toHaveBeenCalled();
  });

  it('keeps the usual push when the records cannot be read', async () => {
    const { listener, push, records } = setup({ news: false, pushToken: 't' });
    records.newsOf.mockRejectedValueOnce(new Error('statement timeout'));
    await run(listener);
    expect(push.sendPushNotification).toHaveBeenCalledTimes(1);
    expect(records.sendEmail).not.toHaveBeenCalled();
  });

  it('tells nothing of a history import', async () => {
    const { listener, push, records } = setup({ news: true, pushToken: 't' });
    await run(listener, imported(true));
    expect(records.newsOf).not.toHaveBeenCalled();
    expect(push.sendPushNotification).not.toHaveBeenCalled();
  });
});
