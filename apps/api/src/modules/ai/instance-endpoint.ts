/**
 * Instance-wide AI endpoint settings: one OpenAI-compatible base URL that the
 * administrator sets (LiteLLM, Ollama, vLLM, LM Studio, OpenRouter, a company
 * proxy), so every instance AI call goes through it whatever the provider or
 * model behind it, plus the settings of voice-note transcription.
 *
 * This file is the only place that reads and validates these variables. It
 * is made of pure functions (no I/O, no logging, no framework), so it can be
 * read, tested and reviewed on its own. Its rules:
 *
 * - Nothing is hard-coded except the documented defaults below.
 * - A bad value never crashes the API. It turns the feature OFF ("invalid"):
 *   data is never sent to a different destination than the administrator
 *   meant, for example OpenAI because a custom URL had a typo.
 * - A key is only sent to the URL it was set for. OPENAI_API_KEY never goes
 *   to a custom URL, and AI_API_KEY never goes to a transcription URL that
 *   has its own variable.
 * - Problems are described by variable name only. Values (keys, URLs, which
 *   may carry credentials) are never put in a message.
 *
 * The URLs are set by the administrator, not by a user, so they do not carry
 * the SSRF risk that AI_ALLOW_CUSTOM_ENDPOINTS guards against; that flag
 * keeps applying to the endpoints users add themselves.
 */

/** The environment variables this file reads. */
export const AI_ENDPOINT_ENV = {
  baseUrl: 'AI_BASE_URL',
  apiKey: 'AI_API_KEY',
  structuredOutput: 'AI_STRUCTURED_OUTPUT',
  transcriptionBaseUrl: 'AI_TRANSCRIPTION_BASE_URL',
  transcriptionApiKey: 'AI_TRANSCRIPTION_API_KEY',
  transcriptionModel: 'AI_TRANSCRIPTION_MODEL',
  transcriptionLanguage: 'AI_TRANSCRIPTION_LANGUAGE',
  openaiApiKey: 'OPENAI_API_KEY',
} as const;

export type AiEndpointEnvName =
  (typeof AI_ENDPOINT_ENV)[keyof typeof AI_ENDPOINT_ENV];

export const AI_ENDPOINT_ENV_NAMES = Object.values(
  AI_ENDPOINT_ENV,
) as AiEndpointEnvName[];

/** Placeholder for endpoints that need no key (local Ollama, LM Studio). */
export const NO_API_KEY = 'not-needed';

/** Transcription model when AI_TRANSCRIPTION_MODEL is not set. */
export const DEFAULT_TRANSCRIPTION_MODEL = 'whisper-1';

/** Value of AI_TRANSCRIPTION_LANGUAGE that lets the model detect the language. */
export const TRANSCRIPTION_LANGUAGE_AUTO = 'auto';

/** ISO 639-1 (or 639-3) language code, as Whisper-compatible APIs take it. */
const LANGUAGE_CODE = /^[a-z]{2,3}$/;

/** Reads one environment variable; an empty or blank value counts as unset. */
export type EnvReader = (name: AiEndpointEnvName) => string | undefined;

export const readerOf =
  (env: Record<string, string | undefined>): EnvReader =>
  (name) =>
    env[name]?.trim() || undefined;

/**
 * json_schema: the backend is asked for JSON-schema output (and the schema
 * goes in the prompt if it refuses it); json_prompt: the schema goes in the
 * prompt straight away, for backends that reject recursive schemas.
 */
export type AiStructuredOutputMode = 'json_schema' | 'json_prompt';
const STRUCTURED_OUTPUT_MODES: readonly AiStructuredOutputMode[] = [
  'json_schema',
  'json_prompt',
];
const DEFAULT_STRUCTURED_OUTPUT: AiStructuredOutputMode = 'json_schema';

/** The state of a setting: not set, set but unusable, or usable. */
export type Setting<T> =
  | { kind: 'off' }
  | { kind: 'invalid'; problems: string[] }
  | { kind: 'on'; value: T; problems: string[] };

type UrlRead =
  | { kind: 'unset' }
  | { kind: 'invalid'; problem: string }
  | { kind: 'ok'; url: string };

/**
 * An http(s) base URL without credentials, query or fragment, and without a
 * trailing slash (so that `/v1/` and `/v1` build the same request URLs).
 */
function readBaseUrl(read: EnvReader, name: AiEndpointEnvName): UrlRead {
  const raw = read(name);
  if (raw === undefined) return { kind: 'unset' };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { kind: 'invalid', problem: `${name} is not a valid URL` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      kind: 'invalid',
      problem: `${name} must start with http:// or https://`,
    };
  }
  if (parsed.username || parsed.password) {
    return {
      kind: 'invalid',
      problem: `${name} must not contain credentials: put the key in its own variable`,
    };
  }
  if (parsed.search || parsed.hash) {
    return {
      kind: 'invalid',
      problem: `${name} must not contain a query or a fragment`,
    };
  }
  return {
    kind: 'ok',
    url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`,
  };
}

export interface InstanceAiEndpoint {
  baseUrl: string;
  /** Undefined for gateways that need no key */
  apiKey: string | undefined;
  structuredOutput: AiStructuredOutputMode;
}

/**
 * The instance endpoint (AI_BASE_URL). Off without AI_BASE_URL; invalid when
 * it is set but unusable, in which case no instance AI runs at all.
 */
export function readInstanceEndpoint(
  read: EnvReader,
): Setting<InstanceAiEndpoint> {
  const url = readBaseUrl(read, AI_ENDPOINT_ENV.baseUrl);
  if (url.kind === 'unset') return { kind: 'off' };
  if (url.kind === 'invalid')
    return { kind: 'invalid', problems: [url.problem] };

  const problems: string[] = [];
  const rawMode = read(AI_ENDPOINT_ENV.structuredOutput);
  const mode = STRUCTURED_OUTPUT_MODES.find(
    (candidate) => candidate === rawMode,
  );
  if (rawMode !== undefined && mode === undefined) {
    problems.push(
      `${AI_ENDPOINT_ENV.structuredOutput} must be ${STRUCTURED_OUTPUT_MODES.join(' or ')}: using ${DEFAULT_STRUCTURED_OUTPUT}`,
    );
  }
  return {
    kind: 'on',
    value: {
      baseUrl: url.url,
      apiKey: read(AI_ENDPOINT_ENV.apiKey),
      structuredOutput: mode ?? DEFAULT_STRUCTURED_OUTPUT,
    },
    problems,
  };
}

export interface TranscriptionSettings {
  /** Undefined: OpenAI's own API */
  baseUrl: string | undefined;
  apiKey: string;
  model: string;
  /**
   * Undefined: the user's app language. 'auto': let the model detect it.
   * Otherwise a fixed language code for every user.
   */
  language: string | undefined;
  /** True when not OpenAI's own Whisper, whose price is known */
  custom: boolean;
}

/**
 * Where voice notes go. The first that applies:
 * 1. AI_TRANSCRIPTION_BASE_URL with AI_TRANSCRIPTION_API_KEY (no other key);
 * 2. the instance endpoint AI_BASE_URL, with AI_TRANSCRIPTION_API_KEY or else
 *    AI_API_KEY;
 * 3. OpenAI, with AI_TRANSCRIPTION_API_KEY or else OPENAI_API_KEY (as before).
 * Off when none applies, invalid when a URL that was set is unusable.
 */
export function readTranscription(
  read: EnvReader,
): Setting<TranscriptionSettings> {
  const own = readBaseUrl(read, AI_ENDPOINT_ENV.transcriptionBaseUrl);
  const endpoint = readInstanceEndpoint(read);
  // A URL that was set but is unusable switches voice notes off: never fall
  // back to another destination than the administrator meant
  if (own.kind === 'invalid')
    return { kind: 'invalid', problems: [own.problem] };
  if (own.kind === 'unset' && endpoint.kind === 'invalid') {
    return { kind: 'invalid', problems: endpoint.problems };
  }

  const problems: string[] = [];
  const rawLanguage = read(
    AI_ENDPOINT_ENV.transcriptionLanguage,
  )?.toLowerCase();
  let language: string | undefined;
  if (
    rawLanguage === TRANSCRIPTION_LANGUAGE_AUTO ||
    (rawLanguage && LANGUAGE_CODE.test(rawLanguage))
  ) {
    language = rawLanguage;
  } else if (rawLanguage !== undefined) {
    problems.push(
      `${AI_ENDPOINT_ENV.transcriptionLanguage} must be a language code such as en or ${TRANSCRIPTION_LANGUAGE_AUTO}: using each user's language`,
    );
  }
  const model =
    read(AI_ENDPOINT_ENV.transcriptionModel) ?? DEFAULT_TRANSCRIPTION_MODEL;
  const ownKey = read(AI_ENDPOINT_ENV.transcriptionApiKey);

  if (own.kind === 'ok') {
    return {
      kind: 'on',
      value: {
        baseUrl: own.url,
        apiKey: ownKey ?? NO_API_KEY,
        model,
        language,
        custom: true,
      },
      problems,
    };
  }
  if (endpoint.kind === 'on') {
    return {
      kind: 'on',
      value: {
        baseUrl: endpoint.value.baseUrl,
        apiKey: ownKey ?? endpoint.value.apiKey ?? NO_API_KEY,
        model,
        language,
        custom: true,
      },
      problems,
    };
  }
  const openaiKey = ownKey ?? read(AI_ENDPOINT_ENV.openaiApiKey);
  if (!openaiKey) return { kind: 'off' };
  return {
    kind: 'on',
    value: {
      baseUrl: undefined,
      apiKey: openaiKey,
      model,
      language,
      custom: false,
    },
    problems,
  };
}

/**
 * Everything wrong or ignored in the configuration, one sentence each and
 * without values, for the log at boot.
 */
export function instanceAiConfigProblems(read: EnvReader): string[] {
  const endpoint = readInstanceEndpoint(read);
  const transcription = readTranscription(read);
  const problems = [
    ...(endpoint.kind === 'off' ? [] : endpoint.problems),
    ...(transcription.kind === 'off' ? [] : transcription.problems),
  ];
  if (endpoint.kind === 'off' && read(AI_ENDPOINT_ENV.apiKey)) {
    problems.push(
      `${AI_ENDPOINT_ENV.apiKey} is set without ${AI_ENDPOINT_ENV.baseUrl}: ignored`,
    );
  }
  if (endpoint.kind === 'invalid') {
    problems.push('Instance AI is off until AI_BASE_URL is fixed');
  }
  // The same sentence once, whichever setting reported it
  return [...new Set(problems)];
}
