import { z } from 'zod';

import { AiErrorCode, AiTask } from '@openathlete/shared';

import { AiProviderException, isRetryableAiError } from '../ai.errors';
import { ResolvedAiModel } from './ai-model-resolver.service';
import { AiService } from './ai.service';

// Jest cannot load Mastra's ESM providers; the real calls are covered by
// test/agents.test.cjs against the build
const generate = jest.fn();
const agentConfigs: unknown[] = [];
jest.mock('@mastra/core/agent', () => ({
  Agent: jest.fn().mockImplementation((config: unknown) => {
    agentConfigs.push(config);
    return { generate };
  }),
}));

const agent = { id: 'test-agent', name: 'Test', instructions: 'Be helpful' };

const ownKeyModel: ResolvedAiModel = {
  task: AiTask.EVENT_GENERATION,
  source: 'own_key',
  userId: 1,
  provider: 'anthropic',
  modelId: 'claude-sonnet-4-5',
  credentialId: 42,
  config: { id: 'anthropic/claude-sonnet-4-5', apiKey: 'sk-ant-user' },
};

function setup(customInstructions: string | null = null) {
  const prisma = {
    aiCredential: { update: jest.fn().mockResolvedValue({}) },
    aiCustomInstruction: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          customInstructions === null
            ? null
            : { instructions: customInstructions },
        ),
    },
  };
  const usage = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    prisma,
    usage,
    service: new AiService(prisma as never, usage as never),
  };
}

describe('AiService', () => {
  beforeEach(() => {
    generate.mockReset();
    agentConfigs.length = 0;
  });

  it("runs the agent on the resolved model and the user's key", async () => {
    const { service } = setup();
    generate.mockResolvedValue({ text: 'Hello' });

    await expect(service.generateText(agent, ownKeyModel, 'Hi')).resolves.toBe(
      'Hello',
    );
    expect(agentConfigs[0]).toMatchObject({
      id: 'test-agent',
      instructions: 'Be helpful',
      model: { id: 'anthropic/claude-sonnet-4-5', apiKey: 'sk-ant-user' },
    });
  });

  it('counts the tokens of the call for the user who pays for it', async () => {
    const { service, usage } = setup();
    generate.mockResolvedValue({
      text: 'Hello',
      usage: { inputTokens: 5, outputTokens: 2 },
      totalUsage: { inputTokens: 120, outputTokens: 30 },
    });

    await service.generateText(agent, ownKeyModel, 'Hi');

    expect(usage.record).toHaveBeenCalledWith(ownKeyModel, {
      inputTokens: 120,
      outputTokens: 30,
    });
  });

  it('asks for structured output in a provider-portable way', async () => {
    const { service } = setup();
    const schema = z.object({ value: z.number() });
    generate.mockResolvedValue({ object: { value: 3 } });

    await expect(
      service.generateObject(
        agent,
        {
          ...ownKeyModel,
          provider: 'openai',
          modelId: 'gpt-5.1',
          config: { id: 'openai/gpt-5.1', apiKey: 'sk-user' },
        },
        'Count',
        schema,
      ),
    ).resolves.toEqual({ value: 3 });
    expect(generate).toHaveBeenCalledWith(
      'Count',
      expect.objectContaining({
        structuredOutput: {
          schema,
          jsonPromptInjection: 'auto',
          errorStrategy: 'warn',
        },
        providerOptions: {
          openai: { strictJsonSchema: false },
          openaiCompatible: { strictJsonSchema: false },
        },
        abortSignal: expect.any(AbortSignal),
      }),
    );
  });

  it("puts the schema in Claude's prompt, as its JSON output refuses recursion", async () => {
    const { service } = setup();
    const schema = z.object({ value: z.number() });
    generate.mockResolvedValue({ object: { value: 3 } });

    await service.generateObject(agent, ownKeyModel, 'Count', schema);
    expect(generate).toHaveBeenCalledWith(
      'Count',
      expect.objectContaining({
        structuredOutput: expect.objectContaining({
          schema,
          jsonPromptInjection: true,
        }),
      }),
    );
  });

  it('fails clearly when the model returns no valid object', async () => {
    const { service } = setup();
    generate.mockResolvedValue({ object: undefined, text: '' });

    await expect(
      service.generateObject(agent, ownKeyModel, 'x', z.object({})),
    ).rejects.toMatchObject({ code: AiErrorCode.INVALID_OUTPUT });
  });

  it('keeps an answer that only runs over the lengths, cut to fit', async () => {
    const { service, usage } = setup();
    const schema = z.object({
      headline: z.string().max(20),
      points: z.array(z.string()).max(2),
    });
    generate.mockResolvedValue({
      object: undefined,
      text: '```json\n{"headline": "A very long headline over the limit", "points": ["a", "b", "c"]}\n```',
      totalUsage: { inputTokens: 100, outputTokens: 40 },
    });

    const result = await service.generateObject(
      agent,
      ownKeyModel,
      'x',
      schema,
    );

    expect(result.headline.length).toBeLessThanOrEqual(20);
    expect(result.points).toEqual(['a', 'b']);
    // The tokens were spent: they count even though Mastra refused the answer
    expect(usage.record).toHaveBeenCalledWith(ownKeyModel, {
      inputTokens: 100,
      outputTokens: 40,
    });
  });

  it('still refuses an answer of the wrong shape', async () => {
    const { service } = setup();
    generate.mockResolvedValue({
      object: undefined,
      text: '{"headline": 3}',
    });

    await expect(
      service.generateObject(
        agent,
        ownKeyModel,
        'x',
        z.object({ headline: z.string() }),
      ),
    ).rejects.toMatchObject({ code: AiErrorCode.INVALID_OUTPUT });
  });

  it('puts the schema in the prompt when the provider refuses it', async () => {
    const { service } = setup();
    const groq = { ...ownKeyModel, provider: 'groq', modelId: 'gpt-oss-120b' };
    generate
      .mockRejectedValueOnce(
        Object.assign(new Error('`not` is not supported'), { statusCode: 400 }),
      )
      .mockResolvedValueOnce({ object: { value: 3 } });

    await expect(
      service.generateObject(
        agent,
        groq,
        'Count',
        z.object({ value: z.number() }),
      ),
    ).resolves.toEqual({ value: 3 });
    expect(
      generate.mock.calls.map(
        ([, o]) => o.structuredOutput.jsonPromptInjection,
      ),
    ).toEqual(['auto', true]);
  });

  it('does not try again a key without credit', async () => {
    const { service } = setup();
    generate.mockRejectedValue(
      Object.assign(new Error('You have no credits remaining'), {
        statusCode: 429,
      }),
    );

    const error = await service
      .generateObject(
        agent,
        { ...ownKeyModel, provider: 'openai', modelId: 'gpt-4.1' },
        'Count',
        z.object({ value: z.number() }),
      )
      .catch((e: AiProviderException) => e);

    expect(generate).toHaveBeenCalledTimes(1);
    // The owner of the key reads which model failed and what its provider said
    expect((error as AiProviderException).getResponse()).toMatchObject({
      code: AiErrorCode.QUOTA_EXCEEDED,
      source: 'own_key',
      provider: 'openai',
      model: 'gpt-4.1',
      providerMessage: 'You have no credits remaining',
    });
  });

  it("keeps the provider's words to itself on the instance keys and for a rejected key", async () => {
    const { service } = setup();
    generate.mockRejectedValue(
      Object.assign(new Error('Incorrect API key provided: sk-123'), {
        statusCode: 401,
      }),
    );

    for (const model of [
      ownKeyModel,
      { ...ownKeyModel, source: 'hosted' as const, credentialId: null },
    ]) {
      const error = await service
        .generateText(agent, model, 'Hi')
        .catch((e: AiProviderException) => e);
      expect((error as AiProviderException).getResponse()).not.toHaveProperty(
        'providerMessage',
      );
    }
  });

  it('reports a timed out call as one not worth another try', async () => {
    const { service } = setup();
    generate.mockResolvedValue({ text: '', finishReason: 'aborted' });

    const error = await service
      .generateObject(
        agent,
        ownKeyModel,
        'Count',
        z.object({ value: z.number() }),
      )
      .catch((e: AiProviderException) => e);

    expect(isRetryableAiError(error)).toBe(false);
    expect((error as AiProviderException).providerStatus).toBe(504);
  });

  it('records a successful use of the key', async () => {
    const { service, prisma } = setup();
    generate.mockResolvedValue({ text: 'ok' });

    await service.generateText(agent, ownKeyModel, 'Hi');

    expect(prisma.aiCredential.update).toHaveBeenCalledWith({
      where: { aiCredentialId: 42 },
      data: {
        lastUsedAt: expect.any(Date),
        lastError: null,
        lastErrorAt: null,
      },
    });
  });

  it('flags a rejected key and reports it to the caller', async () => {
    const { service, prisma } = setup();
    generate.mockRejectedValue(
      Object.assign(new Error('invalid x-api-key'), {
        cause: { statusCode: 401 },
      }),
    );

    const error = await service
      .generateText(agent, ownKeyModel, 'Hi')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiProviderException);
    expect(error).toMatchObject({ code: AiErrorCode.CREDENTIAL_REJECTED });
    expect(prisma.aiCredential.update).toHaveBeenCalledWith({
      where: { aiCredentialId: 42 },
      data: {
        lastError: AiErrorCode.CREDENTIAL_REJECTED,
        lastErrorAt: expect.any(Date),
      },
    });
  });

  it("does not blame the key for the provider's own failures", async () => {
    const { service, prisma } = setup();
    generate.mockRejectedValue({ statusCode: 503 });

    await expect(
      service.generateText(agent, ownKeyModel, 'Hi'),
    ).rejects.toMatchObject({ code: AiErrorCode.PROVIDER_ERROR });
    expect(prisma.aiCredential.update).not.toHaveBeenCalled();
  });

  it('records nothing for hosted calls', async () => {
    const { service, prisma } = setup();
    generate.mockResolvedValue({ text: 'ok' });

    await service.generateText(
      agent,
      { ...ownKeyModel, source: 'hosted', credentialId: null },
      'Hi',
    );

    expect(prisma.aiCredential.update).not.toHaveBeenCalled();
  });

  it("adds the key owner's instructions for the task after the agent's", async () => {
    const { service, prisma } = setup('Warm up in zone 1');
    generate.mockResolvedValue({ object: { value: 3 } });

    await service.generateObject(
      agent,
      ownKeyModel,
      'Count',
      z.object({ value: z.number() }),
    );

    expect(prisma.aiCustomInstruction.findUnique).toHaveBeenCalledWith({
      where: { userId_task: { userId: 1, task: AiTask.EVENT_GENERATION } },
      select: { instructions: true },
    });
    const { instructions } = agentConfigs[0] as { instructions: string };
    expect(instructions.startsWith('Be helpful\n')).toBe(true);
    expect(instructions).toContain('Warm up in zone 1');
    // The call's data stays in the prompt, after both
    expect(generate).toHaveBeenCalledWith('Count', expect.anything());
  });

  it('edits workouts with the instructions written for generating them', async () => {
    const { service, prisma } = setup('Warm up in zone 1');
    generate.mockResolvedValue({ text: 'ok' });

    await service.generateText(
      agent,
      { ...ownKeyModel, task: AiTask.EVENT_MODIFICATION },
      'Hi',
    );

    expect(prisma.aiCustomInstruction.findUnique).toHaveBeenCalledWith({
      where: { userId_task: { userId: 1, task: AiTask.EVENT_GENERATION } },
      select: { instructions: true },
    });
    expect(
      (agentConfigs[0] as { instructions: string }).instructions,
    ).toContain('Warm up in zone 1');
  });

  it.each([
    AiTask.FEEDBACK_EXTRACTION,
    AiTask.TRAINING_LOAD_ESTIMATION,
  ] as const)(
    'keeps the generic prompt for %s, whose results a coach relies on',
    async (task) => {
      const { service, prisma } = setup('Never report pain as an injury');
      generate.mockResolvedValue({ text: 'ok' });

      await service.generateText(agent, { ...ownKeyModel, task }, 'Hi');

      expect(prisma.aiCustomInstruction.findUnique).not.toHaveBeenCalled();
      expect(agentConfigs[0]).toMatchObject({ instructions: 'Be helpful' });
    },
  );

  it('keeps the generic prompt on the instance keys', async () => {
    const { service, prisma } = setup('Warm up in zone 1');
    generate.mockResolvedValue({ text: 'ok' });

    await service.generateText(
      agent,
      { ...ownKeyModel, source: 'hosted', credentialId: null },
      'Hi',
    );

    expect(prisma.aiCustomInstruction.findUnique).not.toHaveBeenCalled();
    expect(agentConfigs[0]).toMatchObject({ instructions: 'Be helpful' });
  });

  it('keeps the generic prompt when the user wrote no instructions', async () => {
    const { service } = setup();
    generate.mockResolvedValue({ text: 'ok' });

    await service.generateText(agent, ownKeyModel, 'Hi');

    expect(agentConfigs[0]).toMatchObject({ instructions: 'Be helpful' });
  });
});
