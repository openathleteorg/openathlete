import { Queue } from 'bullmq';

import { InjectQueue } from '@nestjs/bullmq';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { AiInsight, Prisma } from '@openathlete/database';
import {
  AI_INSIGHT_TASKS,
  AI_INSIGHT_TIMEOUT_MS,
  AiInsightDto,
  AiInsightErrorCode,
  AiInsightKind,
  AiInsightStatus,
  LookupAiInsightQuery,
  RequestAiInsightDto,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { AiModelResolverService } from 'src/modules/ai';
import { AiNotConfiguredException } from 'src/modules/ai/ai.errors';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import {
  FeatureAccessService,
  featureLockedException,
} from 'src/modules/subscription/services/feature-access.service';

import {
  INSIGHT_BUILDERS,
  InsightBuilder,
  InsightException,
  InsightSubject,
  LANGUAGE_NAMES,
} from './insight-builder';

export const AI_INSIGHT_QUEUE = 'ai-insight';

export interface AiInsightJob {
  aiInsightId: number;
  /** The request the job answers: a newer one makes it obsolete */
  requestedAt: string;
}

/** Set on the insights the server starts itself (the Sunday review) */
export const AUTO_INPUT = { auto: true } as const;

const isAuto = (insight: AiInsight) =>
  (insight.input as { auto?: boolean } | null)?.auto === true;

const timedOut = (insight: AiInsight, now = Date.now()) =>
  insight.status === 'PENDING' &&
  now - insight.requestedAt.getTime() > AI_INSIGHT_TIMEOUT_MS;

export function toAiInsightDto(insight: AiInsight): AiInsightDto {
  const late = timedOut(insight);
  return {
    aiInsightId: insight.aiInsightId,
    kind: insight.kind as AiInsightKind,
    status: late ? AiInsightStatus.FAILED : (insight.status as AiInsightStatus),
    athleteId: insight.athleteId,
    result: insight.status === 'READY' ? insight.result : null,
    errorCode: late ? AiInsightErrorCode.TIMED_OUT : insight.errorCode,
    errorDetail: insight.errorDetail,
    requestedAt: insight.requestedAt.toISOString(),
  };
}

/**
 * The AI insights: asked for by the app, written by a background job and
 * kept, one per user, kind and subject. The request checks everything the
 * user can fix (rights, AI set up, consent) so those fail at once; the job
 * only fails on the provider's side.
 */
@Injectable()
export class AiInsightService {
  private readonly logger = new Logger(AiInsightService.name);
  private readonly builders: Map<AiInsightKind, InsightBuilder>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureAccessService,
    private readonly aiModelResolver: AiModelResolverService,
    @InjectQueue(AI_INSIGHT_QUEUE) private readonly queue: Queue<AiInsightJob>,
    @Inject(INSIGHT_BUILDERS) builders: InsightBuilder[],
  ) {
    this.builders = new Map(builders.map((builder) => [builder.kind, builder]));
  }

  private builder(kind: AiInsightKind): InsightBuilder {
    const builder = this.builders.get(kind);
    if (!builder) throw new NotFoundException(`Unknown insight ${kind}`);
    return builder;
  }

  private async mayUse(userId: number, subject: InsightSubject) {
    return subject.coachOf
      ? this.features.canAsCoach(userId, subject.feature, {
          athleteIds: [subject.coachOf],
        })
      : this.features.can(userId, subject.feature);
  }

  /** Still describes its subject, and is not a failure to try again */
  private kept(insight: AiInsight | null, subject: InsightSubject) {
    if (!insight || insight.status === 'FAILED' || timedOut(insight)) {
      return null;
    }
    if (subject.changedAt && insight.requestedAt < subject.changedAt) {
      return null;
    }
    return insight;
  }

  /** The insight kept for a subject, without asking for one */
  async lookup(
    user: AuthUser,
    query: LookupAiInsightQuery,
  ): Promise<AiInsightDto | null> {
    const subject = await this.builder(query.kind).subject(user, query);
    const insight = await this.prisma.aiInsight.findUnique({
      where: {
        userId_kind_subjectKey: {
          userId: user.userId,
          kind: query.kind,
          subjectKey: subject.subjectKey,
        },
      },
    });
    const kept = this.kept(insight, subject);
    // A result written while the user had the right stays theirs to read
    return kept ? toAiInsightDto(kept) : null;
  }

  async get(user: AuthUser, aiInsightId: number): Promise<AiInsightDto> {
    const insight = await this.prisma.aiInsight.findFirst({
      where: { aiInsightId, userId: user.userId },
    });
    if (!insight) throw new NotFoundException('Insight not found');
    return toAiInsightDto(insight);
  }

  /** Returns the kept insight, or starts writing a new one */
  async request(
    user: AuthUser,
    dto: RequestAiInsightDto,
  ): Promise<AiInsightDto> {
    const builder = this.builder(dto.kind);
    const subject = await builder.subject(user, dto);
    if (!(await this.mayUse(user.userId, subject))) {
      throw featureLockedException(subject.feature);
    }
    // Throws what the user can fix: no model, no consent, allowance spent
    await this.aiModelResolver.resolveForUser(
      AI_INSIGHT_TASKS[dto.kind],
      user.userId,
      {
        athleteId: builder.coachPays
          ? undefined
          : (subject.athleteId ?? undefined),
      },
    );
    await this.assertAthleteConsent(subject);

    const key = {
      userId_kind_subjectKey: {
        userId: user.userId,
        kind: dto.kind,
        subjectKey: subject.subjectKey,
      },
    };
    const previous = await this.prisma.aiInsight.findUnique({ where: key });
    if (!dto.refresh && !builder.alwaysFresh) {
      const kept = this.kept(previous, subject);
      if (kept) return toAiInsightDto(kept);
    }
    const input = builder.input?.(dto, previous);
    const pending = {
      status: 'PENDING' as const,
      athleteId: subject.athleteId,
      input: input ?? Prisma.DbNull,
      result: Prisma.DbNull,
      errorCode: null,
      errorDetail: null,
      requestedAt: new Date(),
    };
    const insight = await this.prisma.aiInsight.upsert({
      where: key,
      create: { ...key.userId_kind_subjectKey, ...pending },
      update: pending,
    });
    await this.enqueue(insight);
    return toAiInsightDto(insight);
  }

  /**
   * Starts an insight nobody asked for (the Sunday review). False when one
   * exists already: the unique key is the claim between schedulers.
   */
  async startAuto(
    kind: AiInsightKind,
    userId: number,
    athleteId: number,
    subjectKey: string,
  ): Promise<boolean> {
    try {
      const insight = await this.prisma.aiInsight.create({
        data: { kind, userId, athleteId, subjectKey, input: AUTO_INPUT },
      });
      await this.enqueue(insight);
      return true;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return false;
      }
      throw error;
    }
  }

  private async enqueue(insight: AiInsight) {
    await this.queue.add(AI_INSIGHT_QUEUE, {
      aiInsightId: insight.aiInsightId,
      requestedAt: insight.requestedAt.toISOString(),
    });
  }

  /** A coach's AI reads an athlete's words only with the athlete's consent */
  private async assertAthleteConsent(subject: InsightSubject) {
    if (!subject.athleteConsent || !subject.athleteId) return;
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: subject.athleteId },
      select: { userId: true },
    });
    if (
      !athlete ||
      !(await this.aiModelResolver.hasDataSharingConsent(athlete.userId))
    ) {
      throw new InsightException(
        AiInsightErrorCode.ATHLETE_CONSENT_REQUIRED,
        'This athlete has not allowed their data to be sent to AI providers',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Writes a pending insight: the job. Never throws: a failure is saved for
   * the app to show, and a retry would only bill the same failure again.
   * Returns the insight when it was written.
   */
  async run(job: AiInsightJob): Promise<AiInsight | null> {
    const insight = await this.prisma.aiInsight.findUnique({
      where: { aiInsightId: job.aiInsightId },
    });
    if (
      !insight ||
      insight.status !== 'PENDING' ||
      insight.requestedAt.toISOString() !== job.requestedAt
    ) {
      return null;
    }
    // Only the request the job answers: a newer one owns the row by now
    const mine = {
      aiInsightId: insight.aiInsightId,
      requestedAt: insight.requestedAt,
    };
    const kind = insight.kind as AiInsightKind;
    try {
      const builder = this.builder(kind);
      const account = await this.prisma.user.findUniqueOrThrow({
        where: { userId: insight.userId },
        select: {
          userId: true,
          email: true,
          language: true,
          athlete: { select: { athleteId: true } },
          // What the request's user carries: the job reads with their rights
          coachAthletes: { select: { athleteId: true } },
          clubMemberships: { select: { clubId: true, role: true } },
        },
      });
      const task = AI_INSIGHT_TASKS[kind];
      const model =
        isAuto(insight) && insight.athleteId
          ? await this.aiModelResolver.tryResolveForAthlete(
              task,
              insight.athleteId,
            )
          : await this.aiModelResolver.resolveForUser(task, insight.userId, {
              athleteId: builder.coachPays
                ? undefined
                : (insight.athleteId ?? undefined),
            });
      if (!model) {
        throw new AiNotConfiguredException(task);
      }
      const result = await builder.generate({
        insight,
        user: account,
        model,
        language: LANGUAGE_NAMES[account.language as Language] ?? 'English',
      });
      const saved = await this.prisma.aiInsight.updateMany({
        where: mine,
        data: { status: 'READY', result, input: Prisma.DbNull },
      });
      return saved.count ? insight : null;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.code === AiInsightErrorCode.UNKNOWN) {
        this.logger.error(
          `Insight ${insight.aiInsightId} (${kind}) failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      await this.prisma.aiInsight.updateMany({
        where: mine,
        data: {
          status: 'FAILED',
          errorCode: failure.code,
          errorDetail: failure.detail,
          input: Prisma.DbNull,
        },
      });
      return null;
    }
  }
}

/** The code the app explains, and on the user's own key what failed */
function failureOf(error: unknown): { code: string; detail: string | null } {
  if (!(error instanceof HttpException)) {
    return { code: AiInsightErrorCode.UNKNOWN, detail: null };
  }
  const body = error.getResponse() as {
    code?: string;
    source?: string;
    provider?: string;
    model?: string;
    providerMessage?: string;
  };
  const detail =
    body.source === 'own_key' && body.provider && body.model
      ? [`${body.provider}/${body.model}`, body.providerMessage]
          .filter(Boolean)
          .join(': ')
      : null;
  return { code: body.code ?? AiInsightErrorCode.UNKNOWN, detail };
}
