import { subject } from '@casl/ability';

import { Injectable, NotFoundException } from '@nestjs/common';

import {
  AiTask,
  CoachAssistantAnswer,
  CoachAssistantAskDto,
} from '@openathlete/shared';

import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';
import { coachAssistantAgent } from 'src/mastra/agents';
import {
  AiModelResolverService,
  AiService,
  ConversationMessage,
} from 'src/modules/ai';
import { AiAthleteConsentRequiredException } from 'src/modules/ai/ai.errors';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { McpServerFactory } from 'src/modules/mcp/server/mcp-server.factory';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { coachAssistantTools } from './coach-assistant.tools';

/** Model steps per answer, tool calls included */
export const COACH_ASSISTANT_MAX_STEPS = 6;

const LANGUAGE_NAMES: Record<string, string> = {
  FR: 'French',
  EN: 'English',
  IT: 'Italian',
  ES: 'Spanish',
  PT_BR: 'Brazilian Portuguese',
  DE: 'German',
  PL: 'Polish',
  NL: 'Dutch',
};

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
    `Language of your answers: ${LANGUAGE_NAMES[params.language] ?? 'English'}`,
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
 * The read-only coach assistant: answers a coach's questions about one of
 * their athletes with the MCP server's read tools. It writes nothing and
 * stores nothing; the conversation stays in the app.
 */
@Injectable()
export class CoachAssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly resolver: AiModelResolverService,
    private readonly ai: AiService,
    private readonly mcpTools: McpServerFactory,
  ) {}

  async ask(
    user: AuthUser,
    dto: CoachAssistantAskDto,
  ): Promise<CoachAssistantAnswer> {
    const athlete = await this.coachedAthlete(user, dto.athleteId);
    // The coach's own key or plan pays: the assistant is their tool
    const model = await this.resolver.resolveForUser(
      AiTask.COACH_ASSISTANT,
      user.userId,
    );
    // The athlete's data leaves only with their permission too
    if (!(await this.resolver.hasDataSharingConsent(athlete.userId))) {
      throw new AiAthleteConsentRequiredException();
    }

    const coach = await this.prisma.user.findUniqueOrThrow({
      where: { userId: user.userId },
      select: { language: true },
    });
    const timeZone = validTimeZone(athlete.user.timeZone);
    const context = contextBlock({
      athleteName: `${athlete.user.firstName} ${athlete.user.lastName}`.trim(),
      today: zonedClock(new Date(), timeZone).date,
      timeZone,
      language: coach.language,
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
      (name) => toolsUsed.push(name),
    );
    const messages = withContext(context, dto.messages);
    const answer = await this.ai.generateWithTools(
      coachAssistantAgent,
      model,
      messages,
      tools,
      COACH_ASSISTANT_MAX_STEPS,
    );
    return { answer, toolsUsed };
  }

  /**
   * An athlete the user coaches through a coach_athlete link, as CASL reads
   * it; never their own athlete profile. Anything else is not found, so the
   * answer tells nothing about who exists.
   */
  private async coachedAthlete(user: AuthUser, athleteId: number) {
    const linked = (user.coachAthletes ?? []).some(
      (link) => link.athleteId === athleteId,
    );
    const athlete = linked
      ? await this.prisma.athlete.findUnique({
          where: { athleteId },
          include: {
            user: {
              select: { firstName: true, lastName: true, timeZone: true },
            },
          },
        })
      : null;
    if (!athlete || athlete.userId === user.userId) {
      throw new NotFoundException('Athlete not found');
    }
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new NotFoundException('Athlete not found');
    }
    return athlete;
  }
}
