import {
  type APIRequestContext,
  type Page,
  expect,
  test,
} from '@playwright/test';

import {
  type TestUser,
  apiHeaders,
  createAthlete,
  createNewUser,
  linkCoach,
} from '../../support/api';
import { setCoachTrial, setPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { API_URL, BILLING_API_URL } from '../../support/env';

// The instance with billing (stripe-mock): coaching is free up to five
// athletes, the sixth waits until the coach has room, and the Coach plans,
// whose first 30 days charge nothing, are sold on the web. The checkout call is intercepted, and the app is told Stripe
// has the prices: stripe-mock knows no lookup key

interface Current {
  maxAthletes: number | null;
  coaching: {
    athletes: number;
    waitingAthletes: number;
    legacy: boolean;
    trial: { status: string; unseen: boolean; endsAt: string | null };
  } | null;
  features: Record<string, { available: boolean; reason: string }>;
}

const current = async (request: APIRequestContext, user: TestUser) =>
  (await (
    await request.get(`${BILLING_API_URL}/subscription/current`, {
      headers: apiHeaders(undefined, user.accessToken),
    })
  ).json()) as Current;

const newCoach = (request: APIRequestContext) =>
  createAthlete(request, { roles: ['COACH'], firstName: 'Coach' });

/** A coach with athletes, linked where nothing is limited (no billing) */
async function coachWith(request: APIRequestContext, athletes: number) {
  const coach = await newCoach(request);
  for (let i = 0; i < athletes; i++) {
    await linkCoach(request, coach, await createAthlete(request));
  }
  return coach;
}

/**
 * The coach invites one more athlete, who accepts on the instance with
 * billing: where the limit applies.
 */
async function oneMoreAthlete(request: APIRequestContext, coach: TestUser) {
  const athlete = await createAthlete(request);
  const invite = await request.post(`${API_URL}/athlete/invite/athlete`, {
    headers: apiHeaders(undefined, coach.accessToken),
    data: { email: athlete.email },
  });
  expect(invite.status(), await invite.text()).toBe(201);
  const headers = apiHeaders(undefined, athlete.accessToken);
  const [invitation] = (await (
    await request.get(`${API_URL}/athlete/invitations/pending`, { headers })
  ).json()) as { athleteInvitationId: number }[];
  return request.post(
    `${BILLING_API_URL}/athlete/invitations/${invitation.athleteInvitationId}/accept`,
    { headers },
  );
}

const coachedBy = async (request: APIRequestContext, coach: TestUser) =>
  (
    (await (
      await request.get(`${BILLING_API_URL}/athlete/coached`, {
        headers: apiHeaders(undefined, coach.accessToken),
      })
    ).json()) as unknown[]
  ).length;

/** Makes the app believe Stripe has the Coach prices */
async function withCoachPrices(page: Page) {
  await page.route('**/subscription/current', async (route) => {
    try {
      const response = await route.fetch();
      const body = (await response.json()) as Current;
      await route.fulfill({
        response,
        json: {
          ...body,
          coaching: body.coaching && { ...body.coaching, plansAvailable: true },
        },
      });
    } catch {
      // The page moved on, or the test ended, while the call was in flight
    }
  });
}

/** Answers the checkout call and keeps what the app sent */
async function interceptCheckout(page: Page) {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/subscription/checkout', async (route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      json: {
        sessionId: 'cs_test_e2e',
        url: `${new URL(page.url()).origin}/dashboard/settings?tab=subscription&canceled=true`,
      },
    });
  });
  return sent;
}

test('the sixth athlete waits for room: the coach is told, and offered Coach with 30 days without a charge', async ({
  page,
  request,
}) => {
  test.slow();
  const coach = await coachWith(request, 5);

  // Neither refused nor linked: the answer is kept until there is room
  const sixth = await oneMoreAthlete(request, coach);
  expect(sixth.status(), await sixth.text()).toBe(201);
  expect(await sixth.json()).toEqual({ waiting: true });
  expect(await coachedBy(request, coach)).toBe(5);
  const after = await current(request, coach);
  expect(after).toMatchObject({
    maxAthletes: 5,
    // No trial starts on its own any more
    coaching: {
      athletes: 5,
      waitingAthletes: 1,
      trial: { status: 'available' },
    },
  });
  expect(after.features['coach-columns']).toMatchObject({ available: false });

  await signIn(page, coach);
  await withCoachPrices(page);
  await page.goto('/dashboard/coach');
  const banner = page.locator('[data-coach-waiting-banner]');
  await expect(banner).toContainText('is waiting for a place');
  await banner.getByRole('link', { name: 'See the plans' }).click();

  const offer = page.locator('[data-coach-offer]');
  await expect(offer.locator('[data-coach-subscribe]')).toContainText(
    'Try Coach for 30 days',
  );
  await expect(offer.locator('[data-coach-no-charge]')).toContainText(
    /Nothing is charged before .+, then €120/,
  );
  await expect(offer.locator('label[for="coach-terms"]')).toContainText(
    'Nothing is charged before',
  );
});

test('a trial that started on its own, before, is told to the coach once', async ({
  page,
  request,
}) => {
  const coach = await coachWith(request, 6);
  setCoachTrial(coach.email, { endsInDays: 20, seen: false });
  await signIn(page, coach);
  await page.goto('/dashboard');
  const dialog = page.locator('[data-coach-trial-dialog]');
  await expect(dialog).toContainText('You now coach 6 athletes');
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await current(request, coach)).coaching?.trial.unseen).toBe(false);

  // Told once
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(dialog).toHaveCount(0);
});

test('after the trial the athletes stay, the next one waits, and the paywall sells Coach then Coach Pro, charged at once', async ({
  page,
  request,
}) => {
  test.slow();
  const coach = await coachWith(request, 5);
  setCoachTrial(coach.email, { endsInDays: -1 });
  expect(await current(request, coach)).toMatchObject({
    maxAthletes: 5,
    coaching: { trial: { status: 'over', unseen: false } },
  });

  const next = await oneMoreAthlete(request, coach);
  expect(await next.json()).toEqual({ waiting: true });
  expect(await coachedBy(request, coach)).toBe(5);

  await signIn(page, coach);
  await withCoachPrices(page);
  const sent = await interceptCheckout(page);
  await page.goto('/dashboard/settings?tab=athletes');
  await page.getByRole('button', { name: 'Invite athlete' }).click();

  const offer = page.locator('[data-coach-offer]');
  await expect(offer).toBeVisible();
  const plans = offer.locator('[data-coach-plan]');
  await expect(plans).toHaveCount(2);
  await expect(plans.nth(0)).toContainText('Coach');
  await expect(plans.nth(0)).toContainText('Up to 15 athletes');
  await expect(plans.nth(0)).toContainText('€120');
  await expect(plans.nth(1)).toContainText('Coach Pro');
  await expect(plans.nth(1)).toContainText('€290');
  // Help to move: the import page; no public discount code
  await expect(offer.locator('[data-migration-help] a')).toHaveAttribute(
    'href',
    /^\/dashboard\/migration/,
  );
  await expect(offer).not.toContainText('MIGRATION');
  // The free days were used: the plan is charged at once, and says so
  await expect(offer.locator('[data-coach-subscribe]')).not.toContainText(
    'Try',
  );
  await expect(offer.locator('[data-coach-no-charge]')).toHaveCount(0);

  await offer.locator('#coach-terms').click();
  await offer.locator('[data-coach-subscribe]').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({
    offer: 'COACH',
    interval: 'year',
    acceptTerms: true,
    source: 'settings_athletes_tab',
  });
});

test('a coach who pays during the trial is told nothing is due before its end', async ({
  page,
  request,
}) => {
  const coach = await coachWith(request, 6);
  setCoachTrial(coach.email, { endsInDays: 20 });
  try {
    await signIn(page, coach);
    await withCoachPrices(page);
    const sent = await interceptCheckout(page);
    await page.goto('/dashboard/settings?tab=subscription');

    // The trial already gives the Supporter perks: no Supporter offer
    await expect(page.locator('[data-coach-offer]')).toBeVisible();
    await expect(page.locator('[data-supporter-offer]')).toHaveCount(0);
    const offer = page.locator('[data-coach-offer]');
    await expect(offer.locator('[data-coach-no-charge]')).toContainText(
      'Nothing to pay before',
    );

    // The box says the trial goes on, not that the subscription starts now
    const consent = offer.locator('label[for="coach-terms"]');
    await expect(consent).toContainText('Nothing is charged before');
    await expect(consent).not.toContainText('right away');

    await offer.locator('#coach-terms').click();
    await offer.locator('[data-coach-subscribe]').click();
    // On to the payment page, whose subscription starts when the trial ends
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ offer: 'COACH', acceptTerms: true });
  } finally {
    setPlan(coach.email, 'free');
  }
});

test('the dashboard counts the free athletes and says what Coach costs after its free days', async ({
  page,
  request,
}) => {
  const coach = await coachWith(request, 4);
  await signIn(page, coach);
  await withCoachPrices(page);
  await page.goto('/dashboard/coach');
  const counter = page.locator('[data-coach-free-counter]');
  await expect(counter).toContainText('4/5 free athletes');

  // Nothing starts at the click: it leads to the plans
  await counter
    .getByRole('link', { name: /Try Coach for 30 days, then €/ })
    .click();
  await expect(page.locator('[data-coach-offer]')).toBeVisible();
  expect(await current(request, coach)).toMatchObject({
    maxAthletes: 5,
    coaching: { trial: { status: 'available' } },
  });
});

test('a coach who arrives with a team reads where the free plan ends, once the onboarding is done', async ({
  page,
  request,
}) => {
  const coach = await createNewUser(request);
  await signIn(page, coach);
  await withCoachPrices(page);
  await page.goto('/dashboard/onboarding');
  await page.getByRole('button', { name: /^Coach athletes/ }).click();
  await page.getByRole('button', { name: '6 to 20' }).click();
  await page.getByRole('button', { name: 'TrainingPeaks' }).click();
  await page.getByRole('button', { name: /^Import it myself/ }).click();
  await page.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: 'Reddit' }).click();

  const note = page.locator('[data-onboarding-coach-plan]');
  await expect(note).toContainText(
    'Coaching your first 5 athletes is free. Beyond that, the Coach plan asks for a card and charges nothing for 30 days.',
  );
  // Nothing starts at the click: it leads to the plans
  await note.getByRole('link', { name: 'See the plans' }).click();
  await expect(page.locator('[data-coach-offer]')).toBeVisible();
  expect(await current(request, coach)).toMatchObject({
    maxAthletes: 5,
    coaching: { trial: { status: 'available' } },
  });
});

test('each plan has its own coaching rights, and an earlier Supporter keeps theirs', async ({
  request,
}) => {
  const [supporter, earlier, onCoach, onPro] = await Promise.all([
    newCoach(request),
    newCoach(request),
    newCoach(request),
    newCoach(request),
  ]);
  setPlan(supporter.email, 'supporter');
  setPlan(earlier.email, 'supporter', { legacyCoaching: true });
  setPlan(onCoach.email, 'coach');
  setPlan(onPro.email, 'coach-pro');

  // Back to free afterwards: other tests read how many people pay (the
  // gauge shows from 25), and the stack's database is shared
  try {
    // Supporter is the athlete's plan
    const now = await current(request, supporter);
    expect(now).toMatchObject({ maxAthletes: 5, coaching: { legacy: false } });
    expect(now.features['coach-columns']).toMatchObject({
      available: false,
      reason: 'locked',
    });
    expect(now.features.lab).toMatchObject({ available: true });

    // Subscribed before the Coach plans: nothing is taken back
    const before = await current(request, earlier);
    expect(before).toMatchObject({
      maxAthletes: null,
      coaching: { legacy: true },
    });
    expect(before.features['coach-columns']).toMatchObject({ available: true });

    const coachPlan = await current(request, onCoach);
    expect(coachPlan.maxAthletes).toBe(15);
    expect(coachPlan.features['coach-columns']).toMatchObject({
      available: true,
    });
    expect(coachPlan.features.lab).toMatchObject({ available: true });
    expect((await current(request, onPro)).maxAthletes).toBeNull();
  } finally {
    for (const user of [supporter, earlier, onCoach, onPro]) {
      setPlan(user.email, 'free');
    }
  }
});

test('anyone creates a club for free, limited by its members and not by its owner', async ({
  page,
  request,
}) => {
  const owner = await newCoach(request);
  const headers = apiHeaders(undefined, owner.accessToken);
  const created = await request.post(`${BILLING_API_URL}/club`, {
    headers,
    data: { name: 'Free Club' },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { clubId } = (await created.json()) as { clubId: number };
  const club = await request.get(`${BILLING_API_URL}/club/${clubId}`, {
    headers,
  });
  expect(await club.json()).toMatchObject({
    acceptsMembers: true,
    capacity: {
      plan: 'free',
      athletes: 0,
      maxAthletes: 30,
      staff: 1,
      maxStaff: 3,
    },
  });
  // A club never stops running: its sessions are not held back
  const session = await request.get(
    `${BILLING_API_URL}/club/${clubId}/sessions`,
    {
      headers,
    },
  );
  expect(session.status()).toBe(200);

  await signIn(page, owner);
  await page.goto(`/dashboard/settings?tab=clubs&club=${clubId}`);
  await expect(page.locator('[data-club-capacity]')).toContainText(
    '0/30 athletes · 1/3 coaches',
  );
  await expect(page.locator('[data-club-limit]')).toHaveCount(0);

  // The same club once it holds thirty athletes
  await page.route(`**/club/${clubId}`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    try {
      const response = await route.fetch();
      const body = (await response.json()) as {
        capacity: Record<string, unknown>;
      };
      await route.fulfill({
        response,
        json: {
          ...body,
          acceptsMembers: false,
          capacity: { ...body.capacity, athletes: 30 },
        },
      });
    } catch {
      // The page moved on while the call was in flight
    }
  });
  await page.reload();
  const limit = page.locator('[data-club-limit]');
  await expect(limit).toContainText('free up to 30 athletes and 3 coaches');
  await expect(limit).toContainText('All your members stay');
  await expect(limit).toContainText('€150 a year');
  await expect(limit.locator('[data-club-upgrade]')).toHaveAttribute(
    'href',
    /^mailto:contact@openathlete\.org\?subject=Club%20plan%20for%20Free%20Club/,
  );
});

// A coach at work who meets the AI is shown the plans made for them, which
// include it; an athlete, Supporter. This instance has no AI key of its own:
// the app is told it has
test('an AI action leads a coach to the Coach plans, and an athlete to Supporter', async ({
  browser,
  page,
  request,
  isMobile,
}) => {
  // The day's menu is a right click: the phone has its own, tested apart
  test.skip(isMobile, 'opens from the desktop calendar');
  const withHostedAi = (target: Page) =>
    target.route('**/ai/access*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), upgradeUnlocksHosted: true },
      });
    });
  const askAi = async (
    target: Page,
    path = '/dashboard/calendar',
    name = 'Set up AI',
  ) => {
    await target.goto(path);
    await target
      .locator('[data-calendar-day]')
      .first()
      .click({ button: 'right' });
    await target.getByRole('menuitem', { name: 'Create with AI' }).click();
    return target.getByRole('dialog', { name });
  };

  // In the coach space, the calendar is an athlete's
  const coach = await coachWith(request, 1);
  const coached = await request.get(`${API_URL}/athlete/coached`, {
    headers: apiHeaders(undefined, coach.accessToken),
  });
  const [{ athleteId }] = (await coached.json()) as { athleteId: number }[];
  await signIn(page, coach);
  await withCoachPrices(page);
  await withHostedAi(page);
  // A coach is shown the plans first, their own key second
  const setup = await askAi(
    page,
    `/dashboard/calendar/${athleteId}`,
    'AI is included in the Coach plans',
  );
  await expect(
    setup.getByRole('button', { name: 'Use my own key' }),
  ).toBeVisible();
  await setup.getByRole('button', { name: 'See the Coach plans' }).click();
  const offer = page.getByRole('dialog', { name: 'AI for your coaching' });
  await expect(offer).toContainText('The Coach plans include AI every week');
  await expect(
    offer.getByRole('button', { name: 'Try Coach for 30 days' }),
  ).toBeVisible();
  await expect(offer).not.toContainText('Become a Supporter');

  const athletePage = await browser.newPage({
    baseURL: test.info().project.use.baseURL,
  });
  await signIn(athletePage, await createAthlete(request));
  await withHostedAi(athletePage);
  const athleteSetup = await askAi(athletePage);
  await athleteSetup
    .getByRole('button', { name: 'Become a Supporter' })
    .click();
  await expect(
    athletePage.getByRole('dialog', { name: 'AI for your training' }),
  ).toBeVisible();
  await athletePage.close();
});
