import { APIRequestContext, expect, test } from '@playwright/test';

import {
  TestUser,
  apiHeaders,
  createCoachWithAthlete,
} from '../../support/api';
import { API_URL } from '../../support/env';

/** The fake LLM as the user's own AI, with their consent to use it */
async function setUpAi(request: APIRequestContext, user: TestUser) {
  const headers = apiHeaders(undefined, user.accessToken);
  const credential = await request.post(`${API_URL}/ai/credentials`, {
    headers,
    data: {
      provider: 'custom',
      apiKey: 'e2e-secret-key-1234',
      baseUrl: 'http://fake-llm:8080/v1',
    },
  });
  expect(credential.status(), await credential.text()).toBe(201);
  const { aiCredentialId } = (await credential.json()) as {
    aiCredentialId: number;
  };
  const models = await request.put(`${API_URL}/ai/models`, {
    headers,
    data: {
      preferences: [{ task: 'DEFAULT', aiCredentialId, modelId: 'fake-coach' }],
    },
  });
  expect(models.ok(), await models.text()).toBe(true);
  await allowAi(request, user);
}

async function allowAi(request: APIRequestContext, user: TestUser) {
  const consent = await request.post(`${API_URL}/ai/consent`, {
    headers: apiHeaders(undefined, user.accessToken),
  });
  expect(consent.status(), await consent.text()).toBe(200);
}

const ask = (request: APIRequestContext, user: TestUser, athleteId: number) =>
  request.post(`${API_URL}/agent/ai/insights`, {
    headers: apiHeaders(undefined, user.accessToken),
    data: {
      kind: 'COACH_ASSISTANT',
      athleteId,
      messages: [{ role: 'user', content: 'How did the last block go?' }],
    },
  });

interface Insight {
  aiInsightId: number;
  status: string;
  result: unknown;
  errorCode: string | null;
}

/** The answer, once the worker has written it */
async function answered(
  request: APIRequestContext,
  user: TestUser,
  aiInsightId: number,
): Promise<Insight> {
  let insight: Insight | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `${API_URL}/agent/ai/insights/${aiInsightId}`,
          { headers: apiHeaders(undefined, user.accessToken) },
        );
        insight = (await response.json()) as Insight;
        return insight.status;
      },
      { timeout: 30_000 },
    )
    .not.toBe('PENDING');
  return insight!;
}

test("a coach asks the assistant about their athlete, never another coach's", async ({
  request,
}) => {
  const mine = await createCoachWithAthlete(request);
  const theirs = await createCoachWithAthlete(request);
  await setUpAi(request, mine.coach);

  // Until the athlete allows AI, their data does not leave
  const refused = await ask(request, mine.coach, mine.athleteId);
  expect(refused.status(), await refused.text()).toBe(403);
  expect(((await refused.json()) as { code: string }).code).toBe(
    'AI_ATHLETE_CONSENT_REQUIRED',
  );

  await allowAi(request, mine.athlete);
  await allowAi(request, theirs.athlete);
  const asked = await ask(request, mine.coach, mine.athleteId);
  expect(asked.status(), await asked.text()).toBe(201);
  const pending = (await asked.json()) as Insight;
  expect(pending.status).toBe('PENDING');
  const answer = await answered(request, mine.coach, pending.aiInsightId);
  expect(answer, JSON.stringify(answer)).toMatchObject({
    status: 'READY',
    result: { answer: expect.any(String), toolsUsed: expect.any(Array) },
  });

  // Another coach's athlete, even one who allowed AI, is not found
  const other = await ask(request, mine.coach, theirs.athleteId);
  expect(other.status(), await other.text()).toBe(404);
  expect(await other.text()).not.toContain(theirs.athlete.email);
});
