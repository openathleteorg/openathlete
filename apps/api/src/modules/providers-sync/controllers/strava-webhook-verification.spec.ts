import { Request, Response } from 'express';

import { Logger } from '@nestjs/common';

import { ProviderOAuthController } from './provider-oauth.controller';

// An ESM package Jest cannot load, reached through the controller's imports
jest.mock('@garmin/fitsdk', () => ({}));

function verify(configured: string | undefined, query: Record<string, string>) {
  const controller = Object.create(
    ProviderOAuthController.prototype,
  ) as ProviderOAuthController;
  const log = jest.fn();
  Object.assign(controller, {
    logger: { log } as unknown as Logger,
    configService: { get: () => configured },
  });
  const response = {
    status: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
    sendStatus: jest.fn().mockReturnThis(),
  };
  void controller.stravaWebhookGet(
    { query } as unknown as Request,
    response as unknown as Response,
  );
  return { response, logged: log.mock.calls.flat().join('\n') };
}

describe('Strava webhook verification', () => {
  const subscribe = { 'hub.mode': 'subscribe', 'hub.challenge': 'c1' };

  it('answers the challenge for the configured token, without logging it', () => {
    const { response, logged } = verify('s3cret', {
      ...subscribe,
      'hub.verify_token': 's3cret',
    });
    expect(response.send).toHaveBeenCalledWith({ 'hub.challenge': 'c1' });
    expect(logged).not.toContain('s3cret');
  });

  it('refuses a wrong token, and any token when none is configured', () => {
    expect(
      verify('s3cret', { ...subscribe, 'hub.verify_token': 'nope' }).response
        .sendStatus,
    ).toHaveBeenCalledWith(403);
    expect(
      verify(undefined, subscribe).response.sendStatus,
    ).toHaveBeenCalledWith(403);
  });
});
