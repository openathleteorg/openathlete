import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { setClubPlan } from '../../support/billing';
import { signIn } from '../../support/browser';
import { BILLING_API_URL, BILLING_WEB_URL } from '../../support/env';

// The instance with billing (stripe-mock): a club is free up to 30
// athletes and 3 coaches, and its owner pays the Club plan for it, once a
// year. stripe-mock knows no lookup key, so the app is told Stripe has the
// price, and the checkout call is intercepted.

const newCoach = (request: APIRequestContext) =>
  createAthlete(request, { roles: ['COACH'], firstName: 'Coach' });

async function newClub(request: APIRequestContext, owner: TestUser) {
  const created = await request.post(`${BILLING_API_URL}/club`, {
    headers: apiHeaders(undefined, owner.accessToken),
    data: { name: 'Lakeside Runners' },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { clubId: number }).clubId;
}

const CHECKOUT = {
  successUrl: 'https://example.com/ok',
  cancelUrl: 'https://example.com/back',
};

test('the Club plan is the owner’s to buy and manage, for their club', async ({
  request,
}) => {
  const owner = await newCoach(request);
  const outsider = await newCoach(request);
  const clubId = await newClub(request, owner);
  const as = (user: TestUser) => apiHeaders(undefined, user.accessToken);
  const club = async () =>
    (await (
      await request.get(`${BILLING_API_URL}/club/${clubId}`, {
        headers: as(owner),
      })
    ).json()) as {
      capacity: { plan: string; maxAthletes: number };
      billing: Record<string, unknown>;
    };
  const checkout = (user: TestUser, acceptTerms?: true) =>
    request.post(`${BILLING_API_URL}/club/${clubId}/subscription/checkout`, {
      headers: as(user),
      data: { ...CHECKOUT, acceptTerms },
    });

  try {
    expect(await club()).toMatchObject({
      capacity: { plan: 'free', maxAthletes: 30 },
      billing: { online: false, currentPeriodEnd: null, pastDue: false },
    });

    // Someone outside the club cannot even learn that it exists
    expect((await checkout(outsider, true)).status()).toBe(404);
    // The terms of sale come first
    const withoutTerms = await checkout(owner);
    expect(withoutTerms.status()).toBe(400);
    expect(await withoutTerms.json()).toMatchObject({
      message: 'TERMS_NOT_ACCEPTED',
    });
    // Nothing to manage before the club paid
    for (const action of ['cancel', 'resume']) {
      const response = await request.post(
        `${BILLING_API_URL}/club/${clubId}/subscription/${action}`,
        { headers: as(owner) },
      );
      expect(response.status(), action).toBe(404);
    }

    // On the plan: more room, and nothing to buy twice
    setClubPlan(clubId, { endsInDays: 200 });
    expect(await club()).toMatchObject({
      capacity: { plan: 'club', maxAthletes: 150, maxStaff: null },
      billing: { online: true, cancelAtPeriodEnd: false },
    });
    const again = await checkout(owner, true);
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({ message: 'CLUB_PLAN_ACTIVE' });

    // Paid by bank transfer: the same room, and nothing to manage online
    setClubPlan(clubId, { endsInDays: 200, online: false });
    expect(await club()).toMatchObject({
      capacity: { plan: 'club' },
      billing: { online: false },
    });
  } finally {
    setClubPlan(clubId, null);
  }
});

test('the owner moves their club to the Club plan from its page', async ({
  page,
  request,
}) => {
  const owner = await newCoach(request);
  const clubId = await newClub(request, owner);
  const clubUrl = `/dashboard/settings?tab=clubs&club=${clubId}`;

  // Stripe has the plan's price
  await page.route(`**/club/${clubId}`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    try {
      const response = await route.fetch();
      const body = (await response.json()) as {
        billing: Record<string, unknown> | null;
      };
      await route.fulfill({
        response,
        json: {
          ...body,
          billing: body.billing && { ...body.billing, purchasable: true },
        },
      });
    } catch {
      // The page moved on while the call was in flight
    }
  });
  // The payment page: the club has paid when the owner comes back from it
  let sent: Record<string, unknown> | null = null;
  await page.route(`**/club/${clubId}/subscription/checkout`, async (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    setClubPlan(clubId, { endsInDays: 365 });
    await route.fulfill({
      status: 201,
      json: { url: `${BILLING_WEB_URL}${clubUrl}&club_plan=success` },
    });
  });

  try {
    await signIn(page, owner);
    await page.goto(clubUrl);
    const plan = page.locator('[data-club-plan]');
    await expect(plan).toHaveAttribute('data-club-plan', 'free');
    await expect(plan).toContainText('Free up to 30 athletes and 3 coaches.');
    await expect(plan).toContainText('up to 150 athletes');

    const buy = plan.locator('button[data-club-upgrade]');
    await expect(buy).toHaveText('Move to Club · €150 a year');
    // Paying by bank transfer stays possible
    await expect(plan.locator('[data-club-plan-transfer]')).toHaveAttribute(
      'href',
      /^mailto:contact@openathlete\.org/,
    );

    // The button always answers: it says what is missing
    await buy.click();
    await expect(plan.getByRole('alert')).toContainText('Tick the box');
    expect(sent).toBeNull();

    await plan.getByRole('checkbox').click();
    await buy.click();
    await expect(page.getByText('is now on the Club plan')).toBeVisible();
    expect(sent).toMatchObject({ acceptTerms: true });
    expect(String(sent!.successUrl)).toContain(
      `club=${clubId}&club_plan=success`,
    );

    await expect(plan).toHaveAttribute('data-club-plan', 'club');
    await expect(plan).toContainText('Club plan · renews on');
    await expect(plan.locator('[data-club-plan-manage]')).toBeVisible();
    await expect(page.locator('[data-club-capacity]')).toContainText(
      'Club plan · 0/150 athletes',
    );
    // The thanks are said once: the address no longer carries them
    await expect(page).not.toHaveURL(/club_plan=success/);

    // Stopping the renewal asks first, and closing changes nothing
    await plan.locator('[data-club-plan-cancel]').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('stays active until');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(plan).toContainText('Club plan · renews on');
  } finally {
    setClubPlan(clubId, null);
  }
});
