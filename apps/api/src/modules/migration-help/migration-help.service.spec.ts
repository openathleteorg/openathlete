import { ServiceUnavailableException } from '@nestjs/common';

import { SendEmailEvent } from 'src/events/send-email.event';

import { MigrationHelpService } from './migration-help.service';

const request = {
  tool: 'NOLIO',
  athleteCount: 12,
  hasExport: false,
} as const;

function setup(notifyEmail: string | undefined) {
  const emit = jest.fn();
  const capture = jest.fn();
  const prisma = {
    user: {
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ email: 'coach@example.com', firstName: 'Lea' }),
    },
  };
  const service = new MigrationHelpService(
    prisma as never,
    { get: () => notifyEmail } as never,
    { emit } as never,
    { capture } as never,
  );
  return { service, emit, capture };
}

describe('MigrationHelpService', () => {
  it('emails the team, who answer the coach by replying', async () => {
    const { service, emit } = setup('team@example.org');

    await service.request(7, request);

    const event = emit.mock
      .calls[0][1] as SendEmailEvent<'migration-help-request'>;
    expect(event.payload).toEqual({
      type: 'migration-help-request',
      to: 'team@example.org',
      replyTo: 'coach@example.com',
      params: { email: 'coach@example.com', firstName: 'Lea', ...request },
    });
  });

  it('tells the analytics where the coach asked, not the email', async () => {
    const { service, emit, capture } = setup('team@example.org');

    await service.request(7, { ...request, source: 'migration_upload' });

    expect(capture).toHaveBeenCalledWith(7, 'migration_help_requested', {
      tool: 'NOLIO',
      athlete_count: 12,
      has_export: false,
      source: 'migration_upload',
    });
    const event = emit.mock
      .calls[0][1] as SendEmailEvent<'migration-help-request'>;
    expect(event.payload.params).not.toHaveProperty('source');
  });

  it('sends nothing on an instance without MIGRATION_HELP_NOTIFY_EMAIL', async () => {
    const { service, emit } = setup('');

    await expect(service.request(7, request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(emit).not.toHaveBeenCalled();
  });
});
