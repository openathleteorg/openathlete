import { Injectable, NotFoundException } from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  AiInsightKind,
  CoachAssistantMessage,
  CoachAssistantResult,
  Feature,
  RequestAiInsightDto,
} from '@openathlete/shared';

import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';
import { coachAssistantAgent } from 'src/mastra/agents';
import { AiService, ConversationMessage } from 'src/modules/ai';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { McpServerFactory } from 'src/modules/mcp/server/mcp-server.factory';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { coachAssistantTools } from '../coach-assistant/coach-assistant.tools';
import {
  InsightBuilder,
  InsightParams,
  InsightRun,
  InsightSubject,
  coachedAthlete,
} from '../insight-builder';

/** Model steps per answer, tool calls included; the last one answers */
export const COACH_ASSISTANT_MAX_STEPS = 6;

interface CoachAssistantInput {
  messages: CoachAssistantMessage[];
}

/**
 * Who the assistant's tools act for: the coach, seeing only this athlete.
 * Every read goes through the MCP tools' access checks and CASL, both built
 * from this user, so neither the coach's own data nor their other athletes
 * can be reached, whatever ids the model passes.
 */
export function assistantPrincipalUser(
  user: AuthUser,
  athleteId: number,
): AuthUser {
  return {
    userId: user.userId,
    email: user.email,
    athlete: null,
    coachAthletes: [{ athleteId }],
    clubMemberships: [],
  };
}

/** What the model reads before the conversation: who, when, which language */
export function contextBlock(params: {
  athleteName: string;
  today: string;
  timeZone: string;
  language: string;
}): string {
  return [
    '=== CONTEXT ===',
    `Athlete: ${params.athleteName}`,
    `Today: ${params.today} (${params.timeZone})`,
    `Language of your answers: ${params.language}`,
    '=== END OF CONTEXT ===',
  ].join('\n');
}

/** The conversation, its first question preceded by the context block */
export function withContext(
  context: string,
  messages: ConversationMessage[],
): ConversationMessage[] {
  return messages.map((message, index) =>
    index === 0
      ? { ...message, content: `${context}\n\n${message.content}` }
      : message,
  );
}

/**
 * The read-only coach assistant: answers a coach's question about one of
 * their athletes with the MCP server's read tools. It writes nothing; the
 * conversation stays in the app, and only the last answer is kept, as any
 * insight's result.
 */
@Injectable()
export class CoachAssistantBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.COACH_ASSISTANT;
  /** Every question is a new one */
  readonly alwaysFresh = true;
  /** The coach's tool: their own key or allowance, never the athlete's */
  readonly coachPays = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly ai: AiService,
    private readonly mcpTools: McpServerFactory,
  ) {}

  /**
   * An athlete the user coaches through a coach_athlete link, never their
   * own profile. Without the link, the athlete is not found, so the answer
   * tells nothing about who exists.
   */
  private async linkedAthlete(user: AuthUser, athleteId: number | undefined) {
    const linked = (user.coachAthletes ?? []).some(
      (link) => link.athleteId === athleteId,
    );
    if (!linked) throw new NotFoundException('Athlete not found');
    return coachedAthlete(this.prisma, this.abilities, user, athleteId);
  }

  async subject(
    user: AuthUser,
    { athleteId }: InsightParams,
  ): Promise<InsightSubject> {
    const athlete = await this.linkedAthlete(user, athleteId);
    return {
      athleteId: athlete.athleteId,
      subjectKey: `athlete:${athlete.athleteId}`,
      feature: Feature.COACH_ASSISTANT,
      coachOf: athlete.athleteId,
      // It reads injuries, questionnaire answers and recovery data
      athleteConsent: true,
    };
  }

  input(dto: RequestAiInsightDto): Prisma.InputJsonValue {
    if (dto.kind !== AiInsightKind.COACH_ASSISTANT) return {};
    return { messages: dto.messages } satisfies CoachAssistantInput;
  }

  async generate({
    insight,
    user,
    model,
    language,
  }: InsightRun): Promise<Prisma.InputJsonValue> {
    // Checked again: the link may have ended since the question was asked
    const athlete = await this.linkedAthlete(
      user,
      insight.athleteId ?? undefined,
    );
    const { messages } = insight.input as unknown as CoachAssistantInput;
    const timeZone = validTimeZone(athlete.user.timeZone);
    const context = contextBlock({
      athleteName: athlete.user.firstName,
      today: zonedClock(new Date(), timeZone).date,
      timeZone,
      language,
    });

    const toolsUsed: string[] = [];
    const tools = coachAssistantTools(
      this.mcpTools.readTools({
        user: assistantPrincipalUser(user, athlete.athleteId),
        scopes: ['read'],
        grantId: 0,
        client: 'other',
      }),
      athlete.athleteId,
      (name) => {
        if (!toolsUsed.includes(name)) toolsUsed.push(name);
      },
    );
    const answer = await this.ai.generateWithTools(
      coachAssistantAgent,
      model,
      withContext(context, messages),
      tools,
      COACH_ASSISTANT_MAX_STEPS,
    );
    return { answer, toolsUsed } satisfies CoachAssistantResult;
  }
}
