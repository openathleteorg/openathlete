type PlannedLoadInputsChangedPayload = {
  athleteId: number;
};

/**
 * An athlete's threshold HR, VMA, threshold pace or training zones were set,
 * changed or removed by hand: the load of the sessions they still have to do
 * reads them, so it is estimated again. The TRIMP of activities does not.
 */
export class PlannedLoadInputsChangedEvent {
  static readonly SLUG = 'athlete.planned-load-inputs-changed';

  constructor(public readonly payload: PlannedLoadInputsChangedPayload) {}
}
