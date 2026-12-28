import { type APIRequestContext, expect, test } from '@playwright/test';

import { type TestUser, apiHeaders, createAthlete } from '../../support/api';
import { signIn } from '../../support/browser';
import { API_URL } from '../../support/env';
import { trackPageProblems } from '../../support/page-health';

test.use({ storageState: { cookies: [], origins: [] } });

const headers = (user: TestUser) => apiHeaders(undefined, user.accessToken);

/** The plans on an athlete's own calendar, by name */
async function plansOf(request: APIRequestContext, athlete: TestUser) {
  const response = await request.get(`${API_URL}/training-plans/applied`, {
    headers: headers(athlete),
  });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { name: string }[]).map((p) => p.name);
}

test('a coach applies a plan to a group, and reads who lacks what it needs', async ({
  page,
  request,
}) => {
  const coach = await createAthlete(request, {
    roles: ['ATHLETE', 'COACH'],
    firstName: 'Olga',
  });
  const [ana, ben, cleo] = [
    await createAthlete(request, { firstName: 'Ana' }),
    await createAthlete(request, { firstName: 'Ben' }),
    await createAthlete(request, { firstName: 'Cleo' }),
  ];

  // A club, its three athletes, and a group of two
  const club = await request.post(`${API_URL}/club`, {
    headers: headers(coach),
    data: { name: 'Track Club' },
  });
  const { clubId } = (await club.json()) as { clubId: number };
  const links = await request.get(`${API_URL}/club/${clubId}/join-links`, {
    headers: headers(coach),
  });
  const { athlete: link } = (await links.json()) as {
    athlete: { token: string };
  };
  for (const athlete of [ana, ben, cleo]) {
    const join = await request.post(
      `${API_URL}/club-join/${link.token}/accept`,
      { headers: headers(athlete) },
    );
    expect(join.status(), await join.text()).toBe(200);
  }
  const detail = (await (
    await request.get(`${API_URL}/club/${clubId}`, { headers: headers(coach) })
  ).json()) as { members: { email: string; athleteId: number }[] };
  const idOf = (user: TestUser) =>
    detail.members.find((member) => member.email === user.email)!.athleteId;
  const group = await request.post(`${API_URL}/athlete-groups`, {
    headers: headers(coach),
    data: { name: 'Sprinters', clubId },
  });
  const { athleteGroupId } = (await group.json()) as {
    athleteGroupId: number;
  };
  await request.post(`${API_URL}/athlete-groups/${athleteGroupId}/athletes`, {
    headers: headers(coach),
    data: { athleteIds: [idOf(ben), idOf(cleo)] },
  });

  // Two plans of a week, with a session every day so that some follow the
  // start whatever its weekday. The second aims at a share of the FTP, which
  // only Ben has
  const createPlan = async (name: string, targets: object[]) => {
    const created = await request.post(`${API_URL}/training-plans`, {
      headers: headers(coach),
      data: {
        name,
        content: {
          cycles: [
            {
              name: 'Block',
              weeks: [
                {
                  weekNumber: 1,
                  sessions: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
                    dayOfWeek,
                    name: `${name} ride`,
                    sport: 'CYCLING',
                    description: '',
                    goalDuration: 3600,
                    workout: {
                      steps: [
                        {
                          stepType: 'STEADY',
                          durationType: 'TIME',
                          durationValue: 3600,
                          targets,
                        },
                      ],
                    },
                  })),
                },
              ],
            },
          ],
        },
      },
    });
    expect(created.status(), await created.text()).toBe(201);
  };
  await createPlan('Easy', []);
  await createPlan('Threshold', [
    {
      targetType: 'POWER',
      metricType: 'FTP_CYCLING',
      targetMin: 90,
      targetMax: 95,
    },
  ]);
  const ftp = await request.post(`${API_URL}/metric`, {
    headers: headers(ben),
    data: { type: 'FTP_CYCLING', value: 250, date: new Date().toISOString() },
  });
  expect(ftp.status(), await ftp.text()).toBe(201);

  await signIn(page, coach);
  await page.addInitScript(() => {
    localStorage.setItem('current_space', 'COACH');
  });
  const problems = trackPageProblems(page);
  await page.goto('/dashboard/plans');

  const dialog = page.getByRole('dialog', { name: /^Apply/ });
  const reviewForGroup = async (plan: string) => {
    await page
      .locator('[data-plan]')
      .filter({ has: page.getByRole('heading', { name: plan }) })
      .getByRole('button', { name: 'Apply', exact: true })
      .click();
    await dialog.getByRole('button', { name: 'Pick a date' }).click();
    await page.getByRole('button', { name: /next month/i }).click();
    await page
      .getByRole('gridcell')
      .getByText('15', { exact: true })
      .first()
      .click();
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: /^\+ .*Sprinters$/ }).click();
    await expect(dialog.getByText('Athletes selected: 2')).toBeVisible();
    await dialog.getByRole('button', { name: 'Preview' }).click();
    await expect(dialog.locator('[data-plan-preview-athlete]')).toHaveCount(2);
  };

  await reviewForGroup('Easy');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByText('Plan applied to 2 athletes')).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await plansOf(request, ben)).toEqual(['Easy']);
  expect(await plansOf(request, cleo)).toEqual(['Easy']);
  expect(await plansOf(request, ana)).toEqual([]);

  // Cleo has no FTP: Ben still gets the plan, and the dialog says why not her
  await reviewForGroup('Threshold');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  const refused = dialog.locator('[data-plan-not-applied]');
  await expect(refused).toContainText('Cleo');
  await expect(refused).toContainText('FTP');
  await expect(refused).not.toContainText('Ben');
  expect((await plansOf(request, ben)).sort()).toEqual(['Easy', 'Threshold']);
  expect(await plansOf(request, cleo)).toEqual(['Easy']);
  expect(problems).toEqual([]);
});
