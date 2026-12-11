import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import {
  HeartRateProfileChangedEvent,
  PlannedLoadInputsChangedEvent,
} from 'src/events';

import { QueueService } from '../modules/queue/queue.service';

/**
 * Queues the TRIMP recalculation when HR max or resting HR change, and that
 * of planned sessions only when what else their estimate reads changes. It
 * runs in the API, where metrics are written; the worker does the
 * recalculation.
 */
@Injectable()
export class TrainingLoadRecalcListener {
  constructor(private readonly queue: QueueService) {}

  @OnEvent(HeartRateProfileChangedEvent.SLUG, { async: true })
  async handle(event: HeartRateProfileChangedEvent) {
    await this.queue.addTrainingLoadRecalcJob(event.payload.athleteId);
  }

  @OnEvent(PlannedLoadInputsChangedEvent.SLUG, { async: true })
  async handlePlanned(event: PlannedLoadInputsChangedEvent) {
    await this.queue.addTrainingLoadRecalcJob(event.payload.athleteId, {
      plannedOnly: true,
    });
  }
}
