import axios from 'axios';

import { StravaProviderService } from './strava.provider.service';

describe('Strava access', () => {
  const account = {
    providerAccountId: 9,
    athleteId: 7,
    externalUserId: '42',
    accessToken: 'token',
    refreshToken: 'r',
    expiresAt: null,
    importActivitiesEnabled: true,
    athlete: { user: {} },
  };
  function setup(found: object | null) {
    const prisma = {
      providerAccount: {
        findFirst: jest.fn().mockResolvedValue(found),
        update: jest.fn().mockResolvedValue({}),
      },
      eventActivity: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const queue = { addActivityImportJob: jest.fn() };
    const config = { get: () => 'x' };
    const service = new StravaProviderService(
      prisma as never,
      config as never,
      queue as never,
    );
    return { service, prisma, queue };
  }
  afterEach(() => jest.restoreAllMocks());

  it('gives the place back to Strava and forgets the tokens', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    const { service, prisma } = setup(null);
    await service.disconnect(account as never);
    expect(post.mock.calls[0][0]).toBe(
      'https://www.strava.com/oauth/deauthorize',
    );
    expect(String(post.mock.calls[0][1])).toBe('access_token=token');
    expect(prisma.providerAccount.update).toHaveBeenCalledWith({
      where: { providerAccountId: 9 },
      data: { accessToken: '', refreshToken: null, expiresAt: null },
    });
  });

  it('never blocks a disconnection', async () => {
    jest.spyOn(axios, 'post').mockRejectedValue(new Error('down'));
    const { service } = setup(null);
    await expect(service.disconnect(account as never)).resolves.toBe(undefined);
  });

  it('leaves the access another account uses', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    const { service } = setup({ providerAccountId: 10 });
    await service.disconnect(account as never);
    expect(post).not.toHaveBeenCalled();
  });

  const webhook = {
    object_id: 5,
    owner_id: 42,
    aspect_type: 'create' as const,
    subscription_id: 3,
  };
  const answer = (owner: number, subscription: unknown = [{ id: 3 }]) =>
    jest.spyOn(axios, 'get').mockImplementation((url) => {
      if (String(url).includes('push_subscriptions')) {
        return subscription instanceof Error
          ? Promise.reject(subscription)
          : Promise.resolve({ data: subscription });
      }
      return Promise.resolve({
        data: {
          id: 5,
          athlete: { id: owner },
          name: 'Run',
          sport_type: 'Run',
          start_date: '2027-01-01T10:00:00Z',
          elapsed_time: 60,
        },
      });
    });

  it('imports an activity of the athlete, reading the subscription once', async () => {
    const get = answer(42);
    const { service, queue } = setup(account);
    await service.handleWebhook(webhook);
    await service.handleWebhook(webhook);
    expect(queue.addActivityImportJob).toHaveBeenCalledTimes(2);
    expect(
      get.mock.calls.filter(([url]) => url.includes('push_subscriptions')),
    ).toHaveLength(1);
  });

  it('ignores another subscription and the activity of someone else', async () => {
    answer(42);
    const other = setup(account);
    await other.service.handleWebhook({ ...webhook, subscription_id: 4 });
    await other.service.handleWebhook({
      ...webhook,
      subscription_id: undefined,
    });
    expect(other.queue.addActivityImportJob).not.toHaveBeenCalled();

    answer(99);
    const stranger = setup(account);
    await stranger.service.handleWebhook(webhook);
    expect(stranger.queue.addActivityImportJob).not.toHaveBeenCalled();
  });

  it('keeps importing while Strava cannot give the subscription', async () => {
    answer(42, new Error('down'));
    const { service, queue } = setup(account);
    await service.handleWebhook(webhook);
    expect(queue.addActivityImportJob).toHaveBeenCalled();
  });
});
