import client, { routes } from '@/utils/axios';

import {
  ActivityCorrection,
  ActivityStream,
  type CompetitionByRefQuery,
  CreateEventDto,
  DuplicateEventDto,
  DuplicateWorkoutDto,
  Event,
  EventNormalizationFactorDto,
  EventSearchResult,
  GetEventWeatherResponseDto,
  MarkSessionDoneDto,
  PlanForAthletesDto,
  PlanForAthletesPreviewDto,
  PlanForAthletesResultDto,
  ReorderWorkoutStepsDto,
  RepeatEventDto,
  SeasonEvent,
  ShiftEventsDto,
  UndoEventBatchResultDto,
  UpdateEventDto,
} from '@openathlete/shared';

export type GetEventNormalizationResponseDto = {
  averageNormalizedSpeed: number | null;
  factors: EventNormalizationFactorDto[];
};

const mapEvent = (event: Event): Event => {
  return {
    ...event,
    startDate: new Date(event.startDate),
    endDate: new Date(event.endDate),
  };
};

export class EventAPI {
  static async createEvent(body: CreateEventDto): Promise<Event> {
    const res = await client.post(routes.event.create, body);
    return mapEvent(res.data);
  }

  static async updateEvent({
    eventId,
    body,
  }: {
    eventId: Event['eventId'];
    body: UpdateEventDto;
  }): Promise<Event> {
    const res = await client.patch(routes.event.update(eventId), body);
    return mapEvent(res.data);
  }

  static async getMyEvents(
    isCoach?: boolean,
    athleteId?: number,
    startDate?: Date,
    endDate?: Date,
    calendarSummary = false,
    signal?: AbortSignal,
  ): Promise<Event[]> {
    const params: Record<string, unknown> = { coach: isCoach, athleteId };

    if (startDate) {
      params.startDate = startDate.toISOString();
    }
    if (endDate) {
      params.endDate = endDate.toISOString();
    }

    if (calendarSummary) params.calendarSummary = true;

    const res = await client.get(routes.event.getMyEvents, { params, signal });
    const data = res.data as Event[];
    return data.map((event) => mapEvent(event));
  }

  static async getSeasonEvents(
    startDate: Date,
    endDate: Date,
    athleteId?: number,
  ): Promise<SeasonEvent[]> {
    const res = await client.get(routes.event.season, {
      params: {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        athleteId,
      },
    });
    return (res.data as SeasonEvent[]).map((event) => ({
      ...event,
      startDate: new Date(event.startDate),
    }));
  }

  static async getUpcomingCompetitions(
    isCoach?: boolean,
    athleteId?: number,
  ): Promise<Event[]> {
    const params: Record<string, unknown> = { coach: isCoach, athleteId };

    const res = await client.get(routes.event.getUpcomingCompetitions, {
      params,
    });
    const data = res.data as Event[];
    return data.map((event) => mapEvent(event));
  }

  static async searchActivities(q: string): Promise<EventSearchResult[]> {
    const res = await client.get(routes.event.search, { params: { q } });
    return res.data as EventSearchResult[];
  }

  /** Applies a correction over the activity's recording, returns it */
  static async addActivityCorrection({
    eventId,
    correction,
  }: {
    eventId: Event['eventId'];
    correction: ActivityCorrection;
  }): Promise<Event> {
    const res = await client.post(
      routes.event.activityCorrections(eventId),
      correction,
    );
    return mapEvent(res.data);
  }

  /** Undoes one correction, or all of them without an index */
  static async removeActivityCorrection({
    eventId,
    index,
  }: {
    eventId: Event['eventId'];
    index?: number;
  }): Promise<Event> {
    const base = routes.event.activityCorrections(eventId);
    const res = await client.delete(
      index === undefined ? base : `${base}/${index}`,
    );
    return mapEvent(res.data);
  }

  /** The race an athlete already has from a site, or null */
  static async findCompetitionByRef(
    query: CompetitionByRefQuery,
  ): Promise<Event | null> {
    const res = await client.get(routes.event.competitionByRef, {
      params: query,
    });
    const { event } = res.data as { event: Event | null };
    return event ? mapEvent(event) : null;
  }

  static async getEvent(eventId: Event['eventId']): Promise<Event> {
    const res = await client.get(routes.event.getEvent(eventId));
    return mapEvent(res.data);
  }

  /** The GPS track of an activity, as a GPX file */
  static async getEventGpx(eventId: Event['eventId']): Promise<Blob> {
    const res = await client.get(routes.event.getEventGpx(eventId), {
      responseType: 'blob',
    });
    return res.data;
  }

  /** The recording of an activity, as a FIT file */
  static async getEventFit(eventId: Event['eventId']): Promise<Blob> {
    const res = await client.get(routes.event.getEventFit(eventId), {
      responseType: 'blob',
    });
    return res.data;
  }

  /** The file an activity was imported from, as it came */
  static async getEventOriginalFile(eventId: Event['eventId']): Promise<Blob> {
    const res = await client.get(routes.event.getEventOriginalFile(eventId), {
      responseType: 'blob',
    });
    return res.data;
  }

  static async getEventStream(
    eventId: Event['eventId'],
    resolution: number,
    keys?: string[],
  ): Promise<ActivityStream> {
    const res = await client.get(routes.event.getEventStream(eventId), {
      params: { resolution, keys: keys?.join(',') },
    });
    return res.data;
  }

  static async getEventWeather(
    eventId: Event['eventId'],
  ): Promise<GetEventWeatherResponseDto | null> {
    const res = await client.get(routes.event.getEventWeather(eventId));
    // An activity without weather answers an empty body
    return res.data || null;
  }

  static async getEventNormalization(
    eventId: Event['eventId'],
  ): Promise<GetEventNormalizationResponseDto> {
    const res = await client.get(routes.event.getEventNormalization(eventId));
    return res.data;
  }

  static async deleteEvent(eventId: Event['eventId']): Promise<void> {
    await client.delete(routes.event.deleteEvent(eventId));
  }

  static async setRelatedActivity({
    eventId,
    activityId,
  }: {
    eventId: Event['eventId'];
    activityId: Event['eventId'];
  }): Promise<void> {
    await client.post(routes.event.setRelatedActivity(eventId, activityId));
  }

  static async unsetRelatedActivity(eventId: Event['eventId']): Promise<void> {
    await client.delete(routes.event.unsetRelatedActivity(eventId));
  }

  static async markSessionDone({
    eventId,
    ...dto
  }: MarkSessionDoneDto & { eventId: Event['eventId'] }): Promise<void> {
    await client.put(routes.event.sessionDone(eventId), dto);
  }

  static async unmarkSessionDone(eventId: Event['eventId']): Promise<void> {
    await client.delete(routes.event.sessionDone(eventId));
  }

  static async getMyIcalCalendarSecret(): Promise<string> {
    const res = await client.get(routes.event.getMyIcalCalendarSecret);
    return res.data;
  }

  /** A new feed token: the previous feed URL stops working */
  static async regenerateMyIcalCalendarSecret(): Promise<string> {
    const res = await client.post(routes.event.getMyIcalCalendarSecret);
    return res.data;
  }

  /**
   * Duplicate an event with optional date override
   * @param eventId - The ID of the event to duplicate
   * @param body - Optional dates for the duplicated event
   * @returns The duplicated event
   */
  static async duplicateEvent({
    eventId,
    body,
  }: {
    eventId: Event['eventId'];
    body?: DuplicateEventDto;
  }): Promise<Event> {
    const res = await client.post(routes.event.duplicate(eventId), body || {});
    return mapEvent(res.data);
  }

  /** Repeats a planned event every few weeks; returns the new occurrences */
  static async repeatEvent(
    eventId: Event['eventId'],
    body: RepeatEventDto,
  ): Promise<Event[]> {
    const res = await client.post(routes.event.repeatEvent(eventId), body);
    return (res.data as Event[]).map(mapEvent);
  }

  /** Applies an edit to an occurrence and the following ones */
  static async updateEventSeries({
    eventId,
    body,
  }: {
    eventId: Event['eventId'];
    body: UpdateEventDto;
  }): Promise<Event[]> {
    const res = await client.patch(routes.event.eventSeries(eventId), body);
    return (res.data as Event[]).map(mapEvent);
  }

  /** Deletes an occurrence and the following ones still to do */
  static async deleteEventSeries(
    eventId: Event['eventId'],
  ): Promise<{ deleted: number }> {
    const res = await client.delete(routes.event.eventSeries(eventId));
    return res.data;
  }

  /** Copies planned events by whole days; returns the copies */
  static async copyEvents(body: ShiftEventsDto): Promise<Event[]> {
    const res = await client.post(routes.event.copyEvents, body);
    return (res.data as Event[]).map(mapEvent);
  }

  /** Moves planned events by whole days; returns them moved */
  static async previewPlanForAthletes(
    body: PlanForAthletesDto,
  ): Promise<PlanForAthletesPreviewDto> {
    return (await client.post(routes.event.planForAthletesPreview, body)).data;
  }

  static async planForAthletes(
    body: PlanForAthletesDto,
  ): Promise<PlanForAthletesResultDto> {
    return (await client.post(routes.event.planForAthletes, body)).data;
  }

  /** Deletes the sessions of a batch that are still to do */
  static async undoBatch(batchId: string): Promise<UndoEventBatchResultDto> {
    return (await client.delete(routes.event.batch(batchId))).data;
  }

  static async moveEvents(body: ShiftEventsDto): Promise<Event[]> {
    const res = await client.post(routes.event.moveEvents, body);
    return (res.data as Event[]).map(mapEvent);
  }

  // ============================================================================
  // Workout-related methods (now integrated with events)
  // ============================================================================

  /**
   * Reorder workout steps for a training event
   * @param eventId - The ID of the training event
   * @param body - The reorder data with step IDs and their new order
   * @returns The updated event with reordered workout steps
   */
  static async reorderWorkoutSteps({
    eventId,
    body,
  }: {
    eventId: Event['eventId'];
    body: ReorderWorkoutStepsDto;
  }): Promise<Event> {
    const res = await client.patch(routes.workout.reorder(eventId), body);
    return mapEvent(res.data);
  }

  /**
   * Duplicate a workout from one training event to another
   * @param sourceEventId - The ID of the source training event with the workout to copy
   * @param body - The target training event ID
   * @returns The updated target event with the duplicated workout
   */
  static async duplicateWorkout({
    sourceEventId,
    body,
  }: {
    sourceEventId: Event['eventId'];
    body: DuplicateWorkoutDto;
  }): Promise<Event> {
    const res = await client.post(
      routes.workout.duplicate(sourceEventId),
      body,
    );
    return mapEvent(res.data);
  }
}
