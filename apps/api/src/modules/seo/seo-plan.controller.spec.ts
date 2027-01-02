import { ForbiddenException } from '@nestjs/common';

import { SEOPlanData } from '@openathlete/shared';

import { AuthUser } from '../auth/decorators/user.decorator';
import { CaslAbilityFactory } from '../auth/services';
import { TrainingPlanService } from '../core/services/training-plan.service';
import { SeoPlanController } from './seo-plan.controller';
import { SeoPlanService } from './seo-plan.service';

// An ESM package Jest cannot load, pulled in through the plan library's
// event service; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const COACHED = 11;
const STRANGER = 99;
const user = {
  userId: 3,
  athlete: { athleteId: 7 },
  coachAthletes: [{ athleteId: COACHED }],
} as AuthUser;
const startDate = new Date('2026-12-14');

function setup() {
  const seoPlan = {
    getTemporaryPlan: jest.fn(async () => ({ plan: { name: 'Marathon' } })),
    claimImport: jest.fn(async () => undefined),
    releaseImport: jest.fn(async () => undefined),
  };
  let nextId = 1;
  const trainingPlans = {
    importSeoPlan: jest.fn(async () => ({ trainingPlanId: nextId++ })),
  };
  const abilities = {
    getFor: jest.fn(async () => ({
      can: (_: string, event: { athleteId: number }) =>
        event.athleteId === COACHED,
    })),
  };
  const controller = new SeoPlanController(
    seoPlan as unknown as SeoPlanService,
    trainingPlans as unknown as TrainingPlanService,
    abilities as unknown as CaslAbilityFactory,
  );
  return { controller, seoPlan, trainingPlans };
}

describe('SeoPlanController.importPlan', () => {
  it("imports into the user's own calendar by default", async () => {
    const { controller, trainingPlans } = setup();

    const result = await controller.importPlan(user, 'token', { startDate });

    expect(trainingPlans.importSeoPlan).toHaveBeenCalledWith(
      user,
      expect.anything() as SEOPlanData,
      startDate,
      undefined,
      'seo:token',
    );
    expect(result).toEqual({ name: 'Marathon', trainingPlanIds: [1] });
  });

  it('imports once per athlete the coach picks', async () => {
    const { controller, trainingPlans, seoPlan } = setup();

    const result = await controller.importPlan(user, 'token', {
      startDate,
      athleteIds: [COACHED, COACHED],
    });

    expect(trainingPlans.importSeoPlan).toHaveBeenCalledTimes(1);
    expect(trainingPlans.importSeoPlan).toHaveBeenCalledWith(
      user,
      expect.anything() as SEOPlanData,
      startDate,
      COACHED,
      'seo:token',
    );
    expect(seoPlan.claimImport).toHaveBeenCalled();
    expect(result.trainingPlanIds).toEqual([1]);
  });

  it('refuses before writing when one athlete is not coached', async () => {
    const { controller, trainingPlans, seoPlan } = setup();

    await expect(
      controller.importPlan(user, 'token', {
        startDate,
        athleteIds: [COACHED, STRANGER],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(trainingPlans.importSeoPlan).not.toHaveBeenCalled();
    expect(seoPlan.claimImport).not.toHaveBeenCalled();
  });

  it('writes nothing when another request has taken the plan', async () => {
    const { controller, trainingPlans, seoPlan } = setup();
    seoPlan.claimImport.mockRejectedValue(new Error('already imported'));

    await expect(
      controller.importPlan(user, 'token', { startDate }),
    ).rejects.toThrow('already imported');
    expect(trainingPlans.importSeoPlan).not.toHaveBeenCalled();
    expect(seoPlan.releaseImport).not.toHaveBeenCalled();
  });

  it('gives the plan back when the import fails', async () => {
    const { controller, trainingPlans, seoPlan } = setup();
    trainingPlans.importSeoPlan.mockRejectedValue(new Error('refused'));

    await expect(
      controller.importPlan(user, 'token', { startDate }),
    ).rejects.toThrow('refused');
    expect(seoPlan.releaseImport).toHaveBeenCalledWith('token');
  });
});
