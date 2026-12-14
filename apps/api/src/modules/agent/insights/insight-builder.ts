import { subject as caslSubject } from '@casl/ability';

import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';

import { AiInsight, Prisma } from '@openathlete/database';
import {
  AiInsightErrorCode,
  AiInsightKind,
  Feature,
  RequestAiInsightDto,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { ResolvedAiModel } from 'src/modules/ai';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** What an insight is about, as a request or a lookup names it */
export interface InsightParams {
  athleteId?: number;
  eventId?: number;
  week?: string;
}

export interface InsightSubject {
  /** The athlete whose data the insight reads */
  athleteId: number | null;
  /** The subject within the kind: one result is kept per user and key */
  subjectKey: string;
  feature: Feature;
  /** Set when the user works as this athlete's coach: a coach tool */
  coachOf?: number;
  /**
   * The insight reads the athlete's own words (messages, feelings,
   * injuries) for someone else: the athlete must have allowed their data
   * to go to AI providers too
   */
  athleteConsent?: boolean;
  /** A kept result older than this no longer describes its subject */
  changedAt?: Date;
}

export interface InsightRun {
  insight: AiInsight;
  /** Who asked: what they may read bounds what the prompt holds */
  user: AuthUser;
  model: ResolvedAiModel;
  /** English name of the language to write in */
  language: string;
}

/** One kind of insight: who may ask for it, and how it is written */
export interface InsightBuilder {
  readonly kind: AiInsightKind;
  /** Checks that the user may read the subject, and names it */
  subject(user: AuthUser, params: InsightParams): Promise<InsightSubject>;
  /** Each request is a new one (a pasted plan): nothing kept answers it */
  readonly alwaysFresh?: boolean;
  /**
   * Runs on the asking coach's own key or allowance only, never on the
   * athlete's Supporter allowance
   */
  readonly coachPays?: boolean;
  /**
   * What the job needs beyond the subject, kept until it ran. `previous`
   * is the insight the new one replaces.
   */
  input?(
    dto: RequestAiInsightDto,
    previous: AiInsight | null,
  ): Prisma.InputJsonValue;
  /** The result, shaped by the kind's schema in libs/shared */
  generate(run: InsightRun): Promise<Prisma.InputJsonValue>;
}

export const INSIGHT_BUILDERS = Symbol('INSIGHT_BUILDERS');

/** A failure the app explains with its own sentence */
export class InsightException extends HttpException {
  constructor(
    readonly code: AiInsightErrorCode,
    message: string,
    status = HttpStatus.UNPROCESSABLE_ENTITY,
  ) {
    super({ statusCode: status, code, message }, status);
  }
}

export const LANGUAGE_NAMES: Record<Language, string> = {
  [Language.FR]: 'French',
  [Language.EN]: 'English',
  [Language.IT]: 'Italian',
  [Language.ES]: 'Spanish',
  [Language.PT_BR]: 'Brazilian Portuguese',
  [Language.DE]: 'German',
  [Language.PL]: 'Polish',
  [Language.NL]: 'Dutch',
};

/** An athlete the user coaches (not themselves), or a 403/404 */
export async function coachedAthlete(
  prisma: PrismaService,
  abilities: CaslAbilityFactory,
  user: AuthUser,
  athleteId: number | undefined,
) {
  const athlete = athleteId
    ? await prisma.athlete.findUnique({
        where: { athleteId },
        include: {
          user: {
            select: { userId: true, firstName: true, timeZone: true },
          },
        },
      })
    : null;
  if (!athlete) throw new NotFoundException('Athlete not found');
  const ability = await abilities.getFor({ user });
  if (
    athlete.athleteId === user.athlete?.athleteId ||
    !ability.can('update', caslSubject('Athlete', athlete))
  ) {
    throw new ForbiddenException('Not a coach of this athlete');
  }
  return athlete;
}

/** An event the user may read, with its athlete, or a 404 */
export async function readableEvent<I extends Prisma.EventInclude>(
  prisma: PrismaService,
  abilities: CaslAbilityFactory,
  user: AuthUser,
  eventId: number | undefined,
  include: I,
) {
  const ability = await abilities.getFor({ user });
  const event = eventId
    ? await prisma.event.findFirst({
        where: { AND: [accessibleBy(ability, 'read').Event, { eventId }] },
        include,
      })
    : null;
  if (!event || !event.athleteId) {
    throw new NotFoundException('Event not found');
  }
  return event as typeof event & { athleteId: number };
}
