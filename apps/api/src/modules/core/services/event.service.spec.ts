import { WorkoutPlannedChangedEvent } from 'src/events';

import { EventService } from './event.service';

// An ESM package Jest cannot load, pulled in through the export service
jest.mock('@garmin/fitsdk', () => ({}));

describe('EventService.emitWorkoutPlannedChanged', () => {
  it('sends the start time, so watches get the athlete’s local day', () => {
    const emit = jest.fn();
    const startDate = new Date('2026-12-09T22:00:00Z'); // 06:00 on the 10th in Perth

    EventService.prototype.emitWorkoutPlannedChanged.call(
      { eventEmitter: { emit } },
      1,
      9,
      7,
      startDate,
      'RUNNING',
    );

    const event = emit.mock.calls[0][1] as WorkoutPlannedChangedEvent;
    expect(event.payload.startDate.toISOString()).toBe(
      '2026-12-09T22:00:00.000Z',
    );
  });
});
