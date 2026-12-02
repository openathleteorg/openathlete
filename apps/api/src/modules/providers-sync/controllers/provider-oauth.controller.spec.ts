import { AxiosError, AxiosHeaders } from 'axios';

import { BadRequestException } from '@nestjs/common';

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
    prisma as never,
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

  it('lets other failures through', async () => {
    const { controller, user } = setup(refusal(503));
    await expect(
      controller.connectProvider(user, 'strava', { code: 'fine' }),
    ).rejects.toBeInstanceOf(AxiosError);
  });
});
