import { AthleteInvitationService } from './athlete-invitation.service';
import { CoachInvitationService } from './coach-invitation.service';
import { InvitationService } from './invitation.service';

describe('InvitationService.verifyInvitationToken', () => {
  const athlete = { verifyInvitationToken: jest.fn() };
  const coach = { verifyInvitationToken: jest.fn() };
  const service = new InvitationService(
    athlete as unknown as AthleteInvitationService,
    coach as unknown as CoachInvitationService,
  );

  // The verify endpoint called without `?token=` reached Prisma with
  // `token: undefined`, which it refuses: a 500 for a link cut short
  it.each([undefined, '', ['a', 'b']])(
    'finds no invitation for the token %p, without a query',
    async (token) => {
      await expect(
        service.verifyInvitationToken(token as unknown as string),
      ).resolves.toBeNull();
      expect(athlete.verifyInvitationToken).not.toHaveBeenCalled();
      expect(coach.verifyInvitationToken).not.toHaveBeenCalled();
    },
  );

  it('looks a real token up', async () => {
    athlete.verifyInvitationToken.mockResolvedValue({ email: 'a@b.c' });
    await expect(service.verifyInvitationToken('abc')).resolves.toEqual({
      email: 'a@b.c',
    });
  });
});
