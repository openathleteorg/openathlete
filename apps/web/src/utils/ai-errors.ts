import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import { AiErrorCode, AiInsightErrorCode } from '@openathlete/shared';

/** The AI error code the API returned, if the error is one. */
export function aiErrorCode(error: unknown): AiErrorCode | null {
  if (!isAxiosError(error)) return null;
  const code = (error.response?.data as { code?: unknown } | undefined)?.code;
  return Object.values(AiErrorCode).includes(code as AiErrorCode)
    ? (code as AiErrorCode)
    : null;
}

interface AiFailureDetail {
  source?: string;
  provider?: string;
  model?: string;
  providerMessage?: string;
}

function aiFailureDetail(error: unknown): AiFailureDetail {
  if (!aiErrorCode(error) || !isAxiosError(error)) return {};
  return (error.response?.data ?? {}) as AiFailureDetail;
}

/**
 * Which of the user's models failed and what its provider answered, to show
 * under the message. Nothing on the instance keys: not theirs to fix.
 */
export function aiErrorDetail(error: unknown): string | undefined {
  const { source, provider, model, providerMessage } = aiFailureDetail(error);
  if (source !== 'own_key' || !provider || !model) return undefined;
  return [`${provider}/${model}`, providerMessage].filter(Boolean).join(': ');
}

/** Why and where an AI call failed, for the failure event. */
export function aiErrorAnalytics(error: unknown) {
  const { source, provider, model } = aiFailureDetail(error);
  return {
    ai_error_code: aiErrorCode(error),
    ai_key_source: source,
    ai_provider: provider,
    ai_model: model,
  };
}

/** A user-facing explanation of an AI failure, or null for other errors. */
export function aiErrorMessage(errorOrCode: unknown): string | null {
  if (
    isAxiosError(errorOrCode) &&
    errorOrCode.response?.data?.code ===
      AiInsightErrorCode.ATHLETE_CONSENT_REQUIRED
  ) {
    return m.ai_insight_error_athlete_consent();
  }
  const code =
    typeof errorOrCode === 'string' &&
    Object.values(AiErrorCode).includes(errorOrCode as AiErrorCode)
      ? (errorOrCode as AiErrorCode)
      : aiErrorCode(errorOrCode);
  switch (code) {
    case AiErrorCode.NOT_CONFIGURED:
      return m.ai_error_not_configured();
    case AiErrorCode.CREDENTIAL_REJECTED:
      return m.ai_error_credential_rejected();
    case AiErrorCode.QUOTA_EXCEEDED:
      return m.ai_error_quota_exceeded();
    case AiErrorCode.HOSTED_QUOTA_EXCEEDED:
      return m.ai_error_hosted_quota_exceeded();
    case AiErrorCode.PROVIDER_ERROR:
      return m.ai_error_provider();
    case AiErrorCode.INVALID_OUTPUT:
      return m.ai_error_invalid_output();
    case AiErrorCode.CONSENT_REQUIRED:
      return m.ai_error_consent_required();
    default:
      return null;
  }
}

/** Why an insight could not be written, from the code saved on it */
export function aiInsightErrorMessage(code: string | null): string {
  switch (code) {
    case AiInsightErrorCode.ATHLETE_CONSENT_REQUIRED:
      return m.ai_insight_error_athlete_consent();
    case AiInsightErrorCode.NOTHING_TO_READ:
      return m.ai_insight_error_nothing_to_read();
    case AiInsightErrorCode.TIMED_OUT:
      return m.ai_insight_error_timed_out();
    default:
      return aiErrorMessage(code) ?? m.ai_insight_error_failed();
  }
}
