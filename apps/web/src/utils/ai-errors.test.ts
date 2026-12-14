import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it } from 'vitest';

import { AiErrorCode } from '@openathlete/shared';

import {
  aiErrorAnalytics,
  aiErrorCode,
  aiErrorDetail,
  aiErrorMessage,
} from './ai-errors';

function apiError(status: number, data: unknown) {
  return new AxiosError(
    'Request failed',
    'ERR_BAD_REQUEST',
    undefined,
    undefined,
    {
      status,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data,
    },
  );
}

describe('aiErrorCode', () => {
  it('reads the AI error code returned by the API', () => {
    expect(
      aiErrorCode(apiError(403, { code: AiErrorCode.NOT_CONFIGURED })),
    ).toBe(AiErrorCode.NOT_CONFIGURED);
  });

  it('ignores other errors', () => {
    expect(aiErrorCode(apiError(400, { message: 'Bad request' }))).toBeNull();
    expect(aiErrorCode(apiError(403, { code: 'SOMETHING_ELSE' }))).toBeNull();
    expect(aiErrorCode(new Error('network'))).toBeNull();
  });
});

describe('aiErrorMessage', () => {
  it('explains each AI failure', () => {
    for (const code of Object.values(AiErrorCode)) {
      expect(aiErrorMessage(code)).toEqual(expect.any(String));
      expect(aiErrorMessage(apiError(422, { code }))).toBe(
        aiErrorMessage(code),
      );
    }
  });

  it('returns null so callers keep their own message', () => {
    expect(aiErrorMessage(new Error('boom'))).toBeNull();
    expect(aiErrorMessage('not-a-code')).toBeNull();
  });
});

describe('aiErrorDetail', () => {
  const failure = {
    code: AiErrorCode.QUOTA_EXCEEDED,
    provider: 'openai',
    model: 'gpt-4.1',
    providerMessage: 'You have no credits remaining',
  };

  it("names the user's model and quotes its provider", () => {
    expect(
      aiErrorDetail(apiError(422, { ...failure, source: 'own_key' })),
    ).toBe('openai/gpt-4.1: You have no credits remaining');
  });

  it('says nothing of the instance keys, nor of other errors', () => {
    expect(
      aiErrorDetail(apiError(422, { ...failure, source: 'hosted' })),
    ).toBeUndefined();
    expect(aiErrorDetail(new Error('network'))).toBeUndefined();
  });

  it('gives the failure event its cause', () => {
    expect(
      aiErrorAnalytics(apiError(422, { ...failure, source: 'own_key' })),
    ).toEqual({
      ai_error_code: AiErrorCode.QUOTA_EXCEEDED,
      ai_key_source: 'own_key',
      ai_provider: 'openai',
      ai_model: 'gpt-4.1',
    });
  });
});
