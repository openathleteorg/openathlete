import { Agent, type ToolsInput } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import type { z } from 'zod';

import { Injectable, Logger } from '@nestjs/common';

import { AiErrorCode, instructionTaskFor } from '@openathlete/shared';

import {
  ClaudeEffort,
  claudeEffortFor,
} from 'src/common/constants/ai-models.constant';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  AiFailureDetail,
  AiProviderException,
  providerStatusOf,
  toAiProviderException,
} from '../ai.errors';
import { withCustomInstructions } from '../custom-instructions';
import { clampToSchema, parseJsonAnswer } from '../structured-output';
import { AiModelConfig, ResolvedAiModel } from './ai-model-resolver.service';
import { AiUsageService, TokenUsage } from './ai-usage.service';

/** What an agent is, independently of the model it runs on. */
export interface AgentSpec {
  id: string;
  name: string;
  description?: string;
  instructions: string;
}

/** A prompt with a picture to read (a screenshot of a training plan) */
export interface AiImagePrompt {
  text: string;
  /** A data URL: data:image/jpeg;base64,... */
  image: string;
}

/** The message a prompt becomes: text alone, or text and its image */
function toMessages(prompt: string | AiImagePrompt) {
  if (typeof prompt === 'string') return prompt;
  return [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: prompt.text },
        // The data URL as is: Mastra reads its media type and bytes
        { type: 'image' as const, image: prompt.image },
      ],
    },
  ];
}
/** One turn of a conversation the app keeps, not the server. */
export type ConversationMessage =
  { role: 'user'; content: string } | { role: 'assistant'; content: string };

/** Long structured generations (full workouts) can take a while. */
const CALL_TIMEOUT_MS = 120_000;

/**
 * The provider SDK already retries transient failures (3 attempts with
 * backoff), so callers only retry invalid answers, never provider errors.
 */
const callSettings = () => ({
  abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
});

/**
 * What the error tells the app about the failed call. The provider's own
 * sentence goes to the key's owner only, and not for a rejected key: some
 * providers quote the key back.
 */
function failureDetail(
  model: ResolvedAiModel,
  error?: unknown,
): AiFailureDetail {
  const quotable =
    model.source === 'own_key' &&
    error instanceof Error &&
    !(error instanceof AiProviderException) &&
    ![401, 403].includes(providerStatusOf(error) ?? 0);
  return {
    source: model.source,
    provider: model.provider,
    model: model.modelId,
    ...(quotable ? { providerMessage: error.message.slice(0, 300) } : {}),
  };
}

/** Claude's reasoning effort for the feature, where the model takes one */
const anthropicOptions = (
  model: ResolvedAiModel,
): { anthropic?: { effort: ClaudeEffort } } => {
  const effort = claudeEffortFor(model.task, model.provider, model.modelId);
  return effort ? { anthropic: { effort } } : {};
};

/**
 * Runs AI agents on the model the resolver picked: the user's own key or the
 * instance's. Every model call of the API goes through here, so errors are
 * translated once (rejected key, quota...) and keys' health is tracked.
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly usage: AiUsageService,
  ) {}

  async generateText(
    agent: AgentSpec,
    model: ResolvedAiModel,
    prompt: string,
  ): Promise<string> {
    const spec = await this.withUserInstructions(agent, model);
    const result = await this.run(model, () =>
      this.createAgent(spec, model.config).generate(prompt, {
        ...callSettings(),
        providerOptions: anthropicOptions(model),
      }),
    );
    if (!result.text) {
      throw new AiProviderException(
        AiErrorCode.PROVIDER_ERROR,
        'The AI model returned an empty answer',
      );
    }
    return result.text;
  }

  /**
   * Answers the last message of a conversation, letting the model call the
   * given tools for at most `maxSteps` model steps in all. The tools are the
   * caller's: what they may read is decided there, never by the model. The
   * last step may not call tools, so the steps paid for end in an answer.
   */
  async generateWithTools(
    agent: AgentSpec,
    model: ResolvedAiModel,
    messages: ConversationMessage[],
    tools: ToolsInput,
    maxSteps: number,
  ): Promise<string> {
    const spec = await this.withUserInstructions(agent, model);
    const result = await this.run(model, () =>
      this.createAgent(spec, model.config, tools).generate(messages, {
        ...callSettings(),
        maxSteps,
        prepareStep: ({ stepNumber }) =>
          stepNumber >= maxSteps - 1
            ? { toolChoice: 'none' as const }
            : undefined,
        providerOptions: anthropicOptions(model),
      }),
    );
    if (!result.text) {
      // The model said nothing, even when it could no longer read
      throw new AiProviderException(
        AiErrorCode.PROVIDER_ERROR,
        'The AI model returned an empty answer',
      );
    }
    return result.text;
  }

  /**
   * Generates a value matching the schema. Models without native JSON output,
   * and Claude, get the schema in the prompt instead; OpenAI's strict mode
   * stays off as it rejects recursive schemas (workout repeat blocks).
   */
  async generateObject<S extends z.ZodTypeAny>(
    agent: AgentSpec,
    model: ResolvedAiModel,
    prompt: string | AiImagePrompt,
    schema: S,
  ): Promise<z.output<S>> {
    const spec = await this.withUserInstructions(agent, model);
    // Claude's native JSON output refuses recursive schemas (workout repeat
    // blocks): the schema goes in the prompt and the answer is validated
    // against it here
    const native = model.provider === 'anthropic' ? true : 'auto';
    const generate = (jsonPromptInjection: true | 'auto') =>
      this.run(model, () =>
        this.createAgent(spec, model.config).generate(toMessages(prompt), {
          ...callSettings(),
          structuredOutput: {
            schema,
            jsonPromptInjection,
            // An answer that fails validation still returns, with its text
            // and usage: it is repaired below, and its tokens are counted
            // either way
            errorStrategy: 'warn',
          },
          providerOptions: {
            openai: { strictJsonSchema: false },
            ...anthropicOptions(model),
          },
        }),
      );
    const result = await generate(native).catch((error: unknown) => {
      // Groq, OpenRouter and Gemma refuse the workout schema itself (`not`,
      // recursion, size) with a 400: the prompt carries it instead
      const refused =
        native !== true &&
        error instanceof AiProviderException &&
        (error.providerStatus === 400 || error.providerStatus === 422);
      if (!refused) throw error;
      this.logger.debug(
        `${model.task} on ${model.provider}/${model.modelId}: request refused, retrying with the schema in the prompt`,
      );
      return generate(true);
    });
    if (result.object !== undefined && result.object !== null) {
      return result.object as z.output<S>;
    }
    return this.repairObject(model, result.text, result.finishReason, schema);
  }

  /**
   * Second chance for an answer Mastra refused: read its JSON ourselves and
   * cut what exceeds the schema's lengths. Still invalid, it fails with
   * INVALID_OUTPUT, which callers may retry.
   */
  private repairObject<S extends z.ZodTypeAny>(
    model: ResolvedAiModel,
    text: string | undefined,
    finishReason: string | undefined,
    schema: S,
  ): z.output<S> {
    const parsed = text ? parseJsonAnswer(text) : undefined;
    const checked =
      parsed === undefined
        ? undefined
        : schema.safeParse(clampToSchema(parsed, schema));
    if (checked?.success) {
      this.logger.debug(
        `${model.task} answer from ${model.provider}/${model.modelId} repaired to fit its schema`,
      );
      return checked.data as z.output<S>;
    }
    const reason = checked
      ? checked.error.issues
          .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
          .join('; ')
      : // What came back, to tell an empty answer from prose or cut JSON
        `unreadable answer (${text?.length ?? 0} chars, finish: ${finishReason ?? 'unknown'}): ${JSON.stringify((text ?? '').slice(0, 300))}`;
    this.logger.warn(
      `${model.task} failed on ${model.provider}/${model.modelId} (${model.source}): invalid structured output: ${reason}`,
    );
    throw new AiProviderException(
      AiErrorCode.INVALID_OUTPUT,
      'The AI model did not return a valid result',
    ).withDetail(failureDetail(model));
  }

  /** A minimal call checking that a key and model work together. */
  async ping(config: AiModelConfig): Promise<void> {
    await this.createAgent(
      {
        id: 'credential-check',
        name: 'Credential check',
        instructions: 'Answer with the single word OK.',
      },
      config,
    ).generate('Say OK.', { abortSignal: AbortSignal.timeout(30_000) });
  }

  /**
   * The key's owner can tell a feature how to work for them (Settings > AI).
   * Their instructions never reach the instance keys: those run the generic
   * prompts only, and stay within the cost the allowance was sized for.
   */
  private async withUserInstructions(
    agent: AgentSpec,
    model: ResolvedAiModel,
  ): Promise<AgentSpec> {
    const task = instructionTaskFor(model.task);
    if (model.source !== 'own_key' || !task) return agent;
    const custom = await this.prisma.aiCustomInstruction.findUnique({
      where: { userId_task: { userId: model.userId, task } },
      select: { instructions: true },
    });
    if (!custom) return agent;
    return {
      ...agent,
      instructions: withCustomInstructions(
        agent.instructions,
        custom.instructions,
      ),
    };
  }

  private createAgent(
    spec: AgentSpec,
    config: AiModelConfig,
    tools?: ToolsInput,
  ) {
    return new Agent({
      id: spec.id,
      name: spec.name,
      description: spec.description,
      instructions: spec.instructions,
      model: config as MastraModelConfig,
      ...(tools ? { tools } : {}),
    });
  }

  private async run<
    T extends {
      totalUsage?: TokenUsage;
      usage?: TokenUsage;
      finishReason?: string;
    },
  >(model: ResolvedAiModel, call: () => Promise<T>): Promise<T> {
    const started = Date.now();
    try {
      const result = await call();
      // The timeout returns an empty answer instead of throwing. With a
      // status, callers do not retry: another try would wait just as long
      if (result.finishReason === 'aborted') {
        throw new AiProviderException(
          AiErrorCode.PROVIDER_ERROR,
          'The AI model took too long to answer',
          504,
        );
      }
      this.logger.debug(
        `${model.task} ran on ${model.provider}/${model.modelId} (${model.source}) in ${Date.now() - started}ms`,
      );
      await this.recordCredentialUse(model, null);
      // Across all steps; failed calls are not counted, their usage is unknown
      await this.usage.record(model, result.totalUsage ?? result.usage);
      return result;
    } catch (error) {
      const failure = toAiProviderException(error).withDetail(
        failureDetail(model, error),
      );
      this.logger.warn(
        `${model.task} failed on ${model.provider}/${model.modelId} (${model.source}): ${failure.code} ${failure.providerStatus ?? ''} ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.recordCredentialUse(model, failure);
      throw failure;
    }
  }

  /** Lets the settings show which keys work, without failing the call. */
  private async recordCredentialUse(
    model: ResolvedAiModel,
    failure: AiProviderException | null,
  ) {
    if (model.credentialId === null) return;
    const keyProblem =
      failure?.code === AiErrorCode.CREDENTIAL_REJECTED ||
      failure?.code === AiErrorCode.QUOTA_EXCEEDED;
    if (failure && !keyProblem) return;
    try {
      await this.prisma.aiCredential.update({
        where: { aiCredentialId: model.credentialId },
        data: failure
          ? { lastError: failure.code, lastErrorAt: new Date() }
          : { lastUsedAt: new Date(), lastError: null, lastErrorAt: null },
      });
    } catch (error) {
      this.logger.warn(
        `Could not record use of AI credential ${model.credentialId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
