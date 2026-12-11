import {
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ApiEnvSchemaType, MigrationHelpRequestDto } from '@openathlete/shared';

import { SendEmailEvent } from 'src/events/send-email.event';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** A coach asks the instance's team to move their team over with them */
@Injectable()
export class MigrationHelpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly emitter: EventEmitter2,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  async request(userId: number, dto: MigrationHelpRequestDto): Promise<void> {
    // Opt-in: a self-hosted instance never sends these requests anywhere
    const to = this.config.get('MIGRATION_HELP_NOTIFY_EMAIL') || undefined;
    if (!to) throw new ServiceUnavailableException('Migration help is off');

    // Also ends the offer of help in the coach's getting-started emails
    const user = await this.prisma.user.update({
      where: { userId },
      data: { migrationHelpRequestedAt: new Date() },
      select: { email: true, firstName: true },
    });
    // Replying to the email answers the coach
    this.emitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'migration-help-request',
        to,
        replyTo: user.email,
        params: {
          ...user,
          tool: dto.tool,
          athleteCount: dto.athleteCount,
          hasExport: dto.hasExport,
        },
      }),
    );
    await this.analytics?.capture(userId, 'migration_help_requested', {
      tool: dto.tool,
      athlete_count: dto.athleteCount,
      has_export: dto.hasExport,
      source: dto.source,
    });
  }
}
