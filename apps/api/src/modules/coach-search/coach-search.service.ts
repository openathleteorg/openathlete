import {
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ApiEnvSchemaType,
  CoachSearchRequest,
  CoachSearchRequestDto,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events/send-email.event';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const select = {
  sport: true,
  goal: true,
  language: true,
  format: true,
  city: true,
  budget: true,
  updatedAt: true,
} as const;

/** "I'm looking for a coach": measures the demand for a coach directory. */
@Injectable()
export class CoachSearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly emitter: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /** Opt-in: a self-hosted instance never sends these requests anywhere */
  private get notifyEmail(): string | undefined {
    return this.config.get('COACH_SEARCH_NOTIFY_EMAIL') || undefined;
  }

  async get(userId: number): Promise<CoachSearchRequest | null> {
    return (await this.prisma.coachSearchRequest.findUnique({
      where: { userId },
      select,
    })) as CoachSearchRequest | null;
  }

  async submit(
    userId: number,
    dto: CoachSearchRequestDto,
  ): Promise<CoachSearchRequest> {
    const to = this.notifyEmail;
    if (!to) throw new ServiceUnavailableException('Coach search is off');

    const data = { ...dto, city: dto.city ?? null };
    const request = await this.prisma.coachSearchRequest.upsert({
      where: { userId },
      create: { ...data, userId },
      update: data,
      select: {
        ...select,
        user: { select: { email: true, firstName: true } },
      },
    });
    const { user, ...saved } = request;
    const { language, ...choices } = data;

    // The athlete asked to be contacted: replying to the email answers them
    this.emitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'coach-search-request',
        to,
        replyTo: user.email,
        params: { ...user, ...choices, coachLanguage: language },
      }),
    );
    await this.analytics?.capture(userId, 'coach_search_submitted', {
      sport: dto.sport,
      language: dto.language,
    });
    return saved as CoachSearchRequest;
  }
}
