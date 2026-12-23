import {
  AI_ENDPOINT_ENV_NAMES,
  NO_API_KEY,
  instanceAiConfigProblems,
  readInstanceEndpoint,
  readTranscription,
  readerOf,
} from './instance-endpoint';

const read = (env: Record<string, string | undefined>) => readerOf(env);

describe('readInstanceEndpoint', () => {
  it('is off without AI_BASE_URL, whatever else is set', () => {
    expect(
      readInstanceEndpoint(
        read({ AI_API_KEY: 'k', AI_STRUCTURED_OUTPUT: 'json_prompt' }),
      ),
    ).toEqual({ kind: 'off' });
    expect(readInstanceEndpoint(read({ AI_BASE_URL: '  ' }))).toEqual({
      kind: 'off',
    });
  });

  it('defaults to the provider JSON schema mode', () => {
    expect(
      readInstanceEndpoint(read({ AI_BASE_URL: 'http://litellm:4000/v1' })),
    ).toEqual({
      kind: 'on',
      value: {
        baseUrl: 'http://litellm:4000/v1',
        apiKey: undefined,
        structuredOutput: 'json_schema',
      },
      problems: [],
    });
  });

  it('reads the key and the structured output mode', () => {
    expect(
      readInstanceEndpoint(
        read({
          AI_BASE_URL: 'https://gw.example/v1',
          AI_API_KEY: 'sk-gw',
          AI_STRUCTURED_OUTPUT: 'json_prompt',
        }),
      ),
    ).toMatchObject({
      kind: 'on',
      value: { apiKey: 'sk-gw', structuredOutput: 'json_prompt' },
    });
  });

  it.each([
    ['http://litellm:4000/v1/', 'http://litellm:4000/v1'],
    ['http://litellm:4000/v1///', 'http://litellm:4000/v1'],
    ['  https://gw.example  ', 'https://gw.example'],
    ['HTTP://LiteLLM:4000/v1', 'http://litellm:4000/v1'],
  ])('normalises %s to %s', (raw, expected) => {
    expect(readInstanceEndpoint(read({ AI_BASE_URL: raw }))).toMatchObject({
      kind: 'on',
      value: { baseUrl: expected },
    });
  });

  it.each([
    ['not a url', 'is not a valid URL'],
    ['litellm:4000/v1', 'must start with http:// or https://'],
    ['ftp://gw/v1', 'must start with http:// or https://'],
    ['file:///etc/passwd', 'must start with http:// or https://'],
    ['http://user:secret@gw/v1', 'must not contain credentials'],
    ['http://gw/v1?key=secret', 'must not contain a query or a fragment'],
    ['http://gw/v1#frag', 'must not contain a query or a fragment'],
  ])('rejects %s, without repeating its value', (raw, problem) => {
    const result = readInstanceEndpoint(read({ AI_BASE_URL: raw }));

    expect(result).toMatchObject({ kind: 'invalid' });
    const problems = (result as { problems: string[] }).problems.join(' ');
    expect(problems).toContain(problem);
    expect(problems).not.toContain('secret');
  });

  it('keeps the default and says so for an unknown structured output mode', () => {
    expect(
      readInstanceEndpoint(
        read({ AI_BASE_URL: 'http://gw/v1', AI_STRUCTURED_OUTPUT: 'jsonn' }),
      ),
    ).toMatchObject({
      kind: 'on',
      value: { structuredOutput: 'json_schema' },
      problems: [expect.stringContaining('AI_STRUCTURED_OUTPUT')],
    });
  });
});

describe('readTranscription', () => {
  it('is off without any endpoint or OpenAI key', () => {
    expect(readTranscription(read({}))).toEqual({ kind: 'off' });
  });

  it('keeps OpenAI Whisper on OPENAI_API_KEY as before', () => {
    expect(readTranscription(read({ OPENAI_API_KEY: 'sk-o' }))).toEqual({
      kind: 'on',
      value: {
        baseUrl: undefined,
        apiKey: 'sk-o',
        model: 'whisper-1',
        language: undefined,
        custom: false,
      },
      problems: [],
    });
  });

  it('follows the instance endpoint, with its key', () => {
    expect(
      readTranscription(
        read({
          AI_BASE_URL: 'http://gw/v1',
          AI_API_KEY: 'sk-gw',
          OPENAI_API_KEY: 'sk-o',
        }),
      ),
    ).toMatchObject({
      kind: 'on',
      value: { baseUrl: 'http://gw/v1', apiKey: 'sk-gw', custom: true },
    });
  });

  it('prefers its own URL, and never sends it the key of another one', () => {
    expect(
      readTranscription(
        read({
          AI_BASE_URL: 'http://gw/v1',
          AI_API_KEY: 'sk-gw',
          OPENAI_API_KEY: 'sk-o',
          AI_TRANSCRIPTION_BASE_URL: 'http://whisper:8000/v1',
        }),
      ),
    ).toMatchObject({
      kind: 'on',
      value: { baseUrl: 'http://whisper:8000/v1', apiKey: NO_API_KEY },
    });
  });

  it('uses its own key, model and language', () => {
    expect(
      readTranscription(
        read({
          AI_TRANSCRIPTION_BASE_URL: 'http://whisper:8000/v1',
          AI_TRANSCRIPTION_API_KEY: 'sk-w',
          AI_TRANSCRIPTION_MODEL: 'whisper-large-v3',
          AI_TRANSCRIPTION_LANGUAGE: 'DE',
        }),
      ),
    ).toEqual({
      kind: 'on',
      value: {
        baseUrl: 'http://whisper:8000/v1',
        apiKey: 'sk-w',
        model: 'whisper-large-v3',
        language: 'de',
        custom: true,
      },
      problems: [],
    });
  });

  it.each(['auto', 'AUTO', 'en', 'fil'])('accepts the language %s', (raw) => {
    expect(
      readTranscription(
        read({ OPENAI_API_KEY: 'k', AI_TRANSCRIPTION_LANGUAGE: raw }),
      ),
    ).toMatchObject({ value: { language: raw.toLowerCase() }, problems: [] });
  });

  it.each(['english', 'e', 'en-US', '12', 'fr; drop table'])(
    'ignores the language %s and says so',
    (raw) => {
      expect(
        readTranscription(
          read({ OPENAI_API_KEY: 'k', AI_TRANSCRIPTION_LANGUAGE: raw }),
        ),
      ).toMatchObject({
        kind: 'on',
        value: { language: undefined },
        problems: [expect.stringContaining('AI_TRANSCRIPTION_LANGUAGE')],
      });
    },
  );

  it('never falls back to OpenAI when a custom URL is unusable', () => {
    for (const env of [
      { AI_BASE_URL: 'oops', OPENAI_API_KEY: 'sk-o' },
      {
        AI_TRANSCRIPTION_BASE_URL: 'oops',
        AI_BASE_URL: 'http://gw/v1',
        OPENAI_API_KEY: 'sk-o',
      },
    ]) {
      expect(readTranscription(read(env))).toMatchObject({ kind: 'invalid' });
    }
  });

  it('still works on its own URL when only AI_BASE_URL is unusable', () => {
    expect(
      readTranscription(
        read({
          AI_BASE_URL: 'oops',
          AI_TRANSCRIPTION_BASE_URL: 'http://whisper/v1',
        }),
      ),
    ).toMatchObject({ kind: 'on', value: { baseUrl: 'http://whisper/v1' } });
  });
});

describe('instanceAiConfigProblems', () => {
  it('has nothing to say about a working or an unused configuration', () => {
    expect(instanceAiConfigProblems(read({}))).toEqual([]);
    expect(
      instanceAiConfigProblems(
        read({ AI_BASE_URL: 'http://gw/v1', AI_API_KEY: 'k' }),
      ),
    ).toEqual([]);
  });

  it('names the variable, never the value, and reports each problem once', () => {
    const problems = instanceAiConfigProblems(
      read({ AI_BASE_URL: 'http://user:topsecret@gw/v1' }),
    );

    expect(problems).toEqual([
      'AI_BASE_URL must not contain credentials: put the key in its own variable',
      'Instance AI is off until AI_BASE_URL is fixed',
    ]);
    expect(problems.join()).not.toContain('topsecret');
  });

  it('says that a key without an endpoint is ignored', () => {
    expect(instanceAiConfigProblems(read({ AI_API_KEY: 'k' }))).toEqual([
      'AI_API_KEY is set without AI_BASE_URL: ignored',
    ]);
  });
});

describe('AI_ENDPOINT_ENV_NAMES', () => {
  it('lists every variable the module reads, once', () => {
    expect(new Set(AI_ENDPOINT_ENV_NAMES).size).toBe(
      AI_ENDPOINT_ENV_NAMES.length,
    );
    expect(AI_ENDPOINT_ENV_NAMES).toContain('AI_BASE_URL');
  });
});
