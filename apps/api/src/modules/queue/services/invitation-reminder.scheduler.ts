import { Queue } from 'bullmq';

import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import {
  InvitationReminderJob,
  InvitationReminderService,
} from 'src/modules/notification/lifecycle/invitation-reminder.service';

/**
 * Every hour, queues the invitation reminders due by now. The job id is the
 * invitation and the reminder, so a run that finds one again queues nothing
 * more.
 */
@Injectable()
export class InvitationReminderScheduler {
  private readonly logger = new Logger(InvitationReminderScheduler.name);

  constructor(
    private readonly reminders: InvitationReminderService,
    @InjectQueue('invitation-reminder')
    private readonly queue: Queue<InvitationReminderJob>,
  ) {}

  @Cron('41 * * * *')
  async queueReminders(now = new Date()): Promise<number> {
    const due = await this.reminders.due(now);
    if (due.length === 0) return 0;
    await this.queue.addBulk(
      due.map((job) => ({
        name: 'invitation-reminder',
        data: job,
        opts: {
          jobId: `invitation-reminder-${job.athleteInvitationId}-${job.reminder}`,
        },
      })),
    );
    this.logger.log(`Queued ${due.length} invitation reminders`);
    return due.length;
  }
}
