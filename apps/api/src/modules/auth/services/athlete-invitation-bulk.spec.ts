import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ApiEnvSchemaType, INVITE_ATHLETE_RESULT } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription';
import { athleteLimitReached } from 'src/modules/subscription/services/subscription.service';

import {
  InvitationBadRequestException,
  InvitationConflictException,
  invitationRefusalCode,
} from './athlete-invitation.errors';
import { AthleteInvitationService } from './athlete-invitation.service';

function setup(prisma: Partial<Record<string, unknown>> = {}) {
  const emitter = { emit: jest.fn() };
  const service = new AthleteInvitationService(
    prisma as unknown as PrismaService,
    {
      get: () => 'http://localhost',
    } as unknown as ConfigService<ApiEnvSchemaType, true>,
    emitter as unknown as EventEmitter2,
    {} as FeatureAccessService,
  );
  return { service, emitter };
}

describe('invitationRefusalCode', () => {
  it('reads the code a single invitation refusal carries', () => {
    expect(
      invitationRefusalCode(
        new InvitationConflictException(
          'x',
          INVITE_ATHLETE_RESULT.ALREADY_LINKED,
        ),
      ),
    ).toBe('ALREADY_LINKED');
    expect(
      invitationRefusalCode(
        new InvitationBadRequestException('x', INVITE_ATHLETE_RESULT.SELF),
      ),
    ).toBe('SELF');
  });

  it('recognises the coach limit', () => {
    expect(invitationRefusalCode(athleteLimitReached(5))).toBe(
      'ATHLETE_LIMIT_REACHED',
    );
  });

  it('calls anything else an error', () => {
    expect(invitationRefusalCode(new Error('boom'))).toBe('ERROR');
    expect(invitationRefusalCode('boom')).toBe('ERROR');
  });

  it('leaves the HTTP body of the single endpoint as it was', () => {
    expect(
      new InvitationConflictException(
        'This athlete is already linked to you',
        INVITE_ATHLETE_RESULT.ALREADY_LINKED,
      ).getResponse(),
    ).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'This athlete is already linked to you',
    });
    expect(
      new InvitationBadRequestException(
        'You cannot invite yourself',
        INVITE_ATHLETE_RESULT.SELF,
      ).getResponse(),
    ).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'You cannot invite yourself',
    });
  });
});

describe('AthleteInvitationService.bulkCreateInvitations', () => {
  it('invites each address and reports each refusal by its code', async () => {
    const { service } = setup();
    const create = jest
      .spyOn(service, 'createInvitation')
      .mockImplementation(async (_coach, email) => {
        if (email === 'linked@example.com') {
          throw new InvitationConflictException(
            'linked',
            INVITE_ATHLETE_RESULT.ALREADY_LINKED,
          );
        }
        if (email === 'pending@example.com') {
          throw new InvitationConflictException(
            'pending',
            INVITE_ATHLETE_RESULT.ALREADY_INVITED,
          );
        }
        if (email === 'me@example.com') {
          throw new InvitationBadRequestException(
            'self',
            INVITE_ATHLETE_RESULT.SELF,
          );
        }
        if (email === 'boom@example.com') throw new Error('database down');
        return {} as Awaited<ReturnType<typeof service.createInvitation>>;
      });

    const response = await service.bulkCreateInvitations(1, [
      'new@example.com',
      'linked@example.com',
      'pending@example.com',
      'me@example.com',
      'not-an-email',
      'boom@example.com',
      'other@example.com',
    ]);

    expect(response).toEqual({
      invited: 2,
      results: [
        { email: 'new@example.com', result: 'INVITED' },
        { email: 'linked@example.com', result: 'ALREADY_LINKED' },
        { email: 'pending@example.com', result: 'ALREADY_INVITED' },
        { email: 'me@example.com', result: 'SELF' },
        { email: 'not-an-email', result: 'INVALID' },
        { email: 'boom@example.com', result: 'ERROR' },
        { email: 'other@example.com', result: 'INVITED' },
      ],
    });
    // An address that is not one is never tried
    expect(create).not.toHaveBeenCalledWith(1, 'not-an-email');
    expect(create).toHaveBeenCalledTimes(6);
  });

  it('stops sending once the coach limit refuses one', async () => {
    const { service } = setup();
    const create = jest
      .spyOn(service, 'createInvitation')
      .mockResolvedValueOnce(
        {} as Awaited<ReturnType<typeof service.createInvitation>>,
      )
      .mockRejectedValueOnce(athleteLimitReached(15));

    const response = await service.bulkCreateInvitations(1, [
      'a@example.com',
      'b@example.com',
      'c@example.com',
      'bad',
    ]);

    expect(response.invited).toBe(1);
    expect(response.results.map((r) => r.result)).toEqual([
      'INVITED',
      'ATHLETE_LIMIT_REACHED',
      'ATHLETE_LIMIT_REACHED',
      'INVALID',
    ]);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('never logs a full address', async () => {
    const { service } = setup();
    jest
      .spyOn(service, 'createInvitation')
      .mockRejectedValue(new Error('boom'));
    const logged = jest
      .spyOn(
        (service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    await service.bulkCreateInvitations(1, ['secret.person@example.com']);

    expect(logged).toHaveBeenCalledTimes(1);
    const message = String((logged.mock.calls[0] as unknown[])[0]);
    expect(message).not.toContain('secret.person');
    expect(message).toContain('s***@example.com');
  });

  it('sends the single invitation email for an address without an account', async () => {
    const coach = {
      userId: 1,
      email: 'coach@example.com',
      firstName: 'Coach',
      lastName: 'One',
      language: 'EN',
    };
    const { service, emitter } = setup({
      user: {
        findUnique: jest
          .fn()
          .mockImplementation(({ where }: { where: { userId?: number } }) =>
            where.userId ? coach : null,
          ),
      },
      athleteInvitation: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ athleteInvitationId: 1 }),
      },
    });

    const response = await service.bulkCreateInvitations(1, [
      'a@example.com',
      'coach@example.com',
      'demo-abc@demo.invalid',
    ]);

    expect(response.results).toEqual([
      { email: 'a@example.com', result: 'INVITED' },
      { email: 'coach@example.com', result: 'SELF' },
      // A demo athlete's placeholder address: nobody to invite
      { email: 'demo-abc@demo.invalid', result: 'INVALID' },
    ]);
    expect(emitter.emit).toHaveBeenCalledTimes(1);
  });
});
