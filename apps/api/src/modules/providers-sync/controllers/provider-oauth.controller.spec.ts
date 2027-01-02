import { AxiosError, AxiosHeaders } from 'axios';

import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import { ProviderOAuthController } from './provider-oauth.controller';

jest.mock('@garmin/fitsdk', () => ({}));

function refusal(status: number) {
  return new AxiosError('refused', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { message: 'Bad Request' },
  });
}

function setup(error: Error) {
  const strava = { connect: jest.fn().mockRejectedValue(error) };
  const prisma = {
    athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 3 }) },
  };
  const controller = new ProviderOAuthController(
    {} as never,
    strava as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    prisma as never,
    {} as never,
    {} as never,
  );
  const user = { userId: 1 } as never;
  return { controller, user };
}

describe('ProviderOAuthController.connectProvider', () => {
  it('answers 400 when the provider refuses a used or expired code', async () => {
    const { controller, user } = setup(refusal(400));
    await expect(
      controller.connectProvider(user, 'strava', { code: 'used' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('says when Strava takes no more athletes', async () => {
    const { controller, user } = setup(refusal(403));
    await expect(
      controller.connectProvider(user, 'strava', { code: 'fine' }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'STRAVA_CONNECTION_LIMIT' },
    });
  });

  it('lets other failures through', async () => {
    const { controller, user } = setup(refusal(503));
    await expect(
      controller.connectProvider(user, 'strava', { code: 'fine' }),
    ).rejects.toBeInstanceOf(AxiosError);
  });

  it('connects Concept2 without returning its tokens', async () => {
    const config = {
      get: (key: string) =>
        ({
          CONCEPT2_CLIENT_ID: 'id',
          CONCEPT2_CLIENT_SECRET: 'secret',
          APP_URL: 'https://app.example.org',
        })[key],
    };
    const concept2 = {
      connect: jest.fn().mockResolvedValue({
        providerAccountId: 7,
        provider: 'CONCEPT2',
        status: 'active',
        athleteId: 3,
        accessToken: 'access',
        refreshToken: 'refresh',
      }),
    };
    const prisma = {
      athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 3 }) },
    };
    const blank = {} as never;
    const controller = new ProviderOAuthController(
      config as never,
      blank,
      blank,
      blank,
      blank,
      blank,
      concept2 as never,
      prisma as never,
      blank,
      blank,
    );
    await expect(
      controller.connectProvider({ userId: 1 } as never, 'concept2', {
        code: 'code',
      }),
    ).resolves.toEqual({
      providerAccountId: 7,
      provider: 'CONCEPT2',
      status: 'active',
      athleteId: 3,
    });
    expect(concept2.connect).toHaveBeenCalledWith('code', 3);
  });
});

describe('ProviderOAuthController.disconnectProvider', () => {
  it('answers 404 when the account is already disconnected', async () => {
    const prisma = {
      athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 3 }) },
      providerAccount: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const controller = new ProviderOAuthController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      prisma as never,
      {} as never,
      {} as never,
    );
    await expect(
      controller.disconnectProvider({ userId: 1 } as never, 'strava'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ProviderOAuthController.importAllActivities', () => {
  it('limits Concept2 history to exactly 31 days', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-25T10:00:00Z'));
    try {
      const prisma = {
        athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 3 }) },
        providerAccount: {
          findFirst: jest.fn().mockResolvedValue({
            providerAccountId: 7,
            status: 'active',
            importActivitiesEnabled: true,
            fullImportRequestedAt: null,
            fullImportCompletedAt: null,
          }),
          update: jest.fn().mockResolvedValue({}),
        },
      };
      const queue = {
        addFullImportJob: jest.fn().mockResolvedValue(undefined),
      };
      const blank = {} as never;
      const controller = new ProviderOAuthController(
        blank,
        blank,
        blank,
        blank,
        blank,
        blank,
        blank,
        prisma as never,
        queue as never,
        blank,
      );
      await controller.importAllActivities({ userId: 1 } as never, 'concept2', {
        months: 24,
      });
      expect(queue.addFullImportJob).toHaveBeenCalledWith(7, {
        since: new Date('2026-11-24T10:00:00Z'),
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ProviderOAuthController.garminWebhook', () => {
  function setup() {
    const garmin = {
      verifyWebhookSecret: jest.fn((secret: string) => secret === 's3cret'),
      handleWebhook: jest.fn(),
    };
    const blank = {} as never;
    const controller = new ProviderOAuthController(
      blank,
      blank,
      garmin as never,
      blank,
      blank,
      blank,
      blank,
      blank,
      blank,
      blank,
    );
    return { controller, garmin };
  }

  it.each([
    [undefined, false],
    ['activity-ping', false],
    [['health-ping'], false],
    // A summary type is no flag: only the first segment says which app speaks
    [['activity-ping', 'legacy'], false],
    ['legacy/activity-ping', true],
    [['legacy', 'deregistration'], true],
    [['legacy'], true],
  ])('path %j: from the former app = %s', async (path, legacy) => {
    const { controller, garmin } = setup();
    await controller.garminWebhook('s3cret', path, { dailies: [] });
    expect(garmin.handleWebhook).toHaveBeenCalledWith({ dailies: [] }, legacy);
  });

  it('refuses a wrong secret before reading the path', async () => {
    const { controller, garmin } = setup();
    await expect(
      controller.garminWebhook('nope', 'legacy', {}),
    ).rejects.toThrow('Unauthorized');
    expect(garmin.handleWebhook).not.toHaveBeenCalled();
  });
});

describe('ProviderOAuthController.concept2Webhook', () => {
  const setup = () => {
    const concept2 = {
      verifyWebhookSecret: jest.fn((secret: string) => secret === 's3cret'),
      handleWebhook: jest.fn(),
    };
    const blank = {} as never;
    return {
      concept2,
      controller: new ProviderOAuthController(
        blank,
        blank,
        blank,
        blank,
        blank,
        blank,
        concept2 as never,
        blank,
        blank,
        blank,
      ),
    };
  };

  it('accepts an authenticated notification', async () => {
    const { controller, concept2 } = setup();
    const event = { data: { type: 'result-added' } };
    await expect(controller.concept2Webhook('s3cret', event)).resolves.toEqual({
      success: true,
    });
    expect(concept2.handleWebhook).toHaveBeenCalledWith(event);
  });

  it('refuses a wrong secret without handling the event', async () => {
    const { controller, concept2 } = setup();
    await expect(
      controller.concept2Webhook('wrong', {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(concept2.handleWebhook).not.toHaveBeenCalled();
  });
});
