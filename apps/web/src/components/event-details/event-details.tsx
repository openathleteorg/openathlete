import { useGetEventQuery } from '@/api/event';
import { useSpaceContext } from '@/contexts/space';
import { useState } from 'react';

import { EVENT_TYPE, Event } from '@openathlete/shared';

import { QuestionnaireEventDetails } from '../questionnaires/questionnaire-event-details';
import { ActivityDetails } from './activity-details';
import { clubSessionIdOf } from './club-session-id';
import { ClubSessionPanel } from './club-session-panel';
import { EventComments } from './event-comments';
import { NoteDetails } from './note-details';
import { TrainingCompetitionDetails } from './training-competition-details';

interface P {
  eventId: Event['eventId'];
}

export function EventDetails({ eventId }: P) {
  const { data: event } = useGetEventQuery(eventId);
  const { space } = useSpaceContext();
  // Kept here: the comments of an activity change places as its page is
  // arranged, and a half-written one must follow
  const [draft, setDraft] = useState('');

  if (event?.type === EVENT_TYPE.ACTIVITY) {
    return (
      <ActivityDetails
        event={event}
        comments={
          <EventComments
            eventId={event.eventId}
            draftReply={space === 'COACH'}
            draft={draft}
            onDraft={setDraft}
          />
        }
      />
    );
  }
  const clubSession = event && clubSessionIdOf(event) && (
    <ClubSessionPanel event={event} />
  );
  if (event?.type === EVENT_TYPE.TRAINING) {
    return (
      <>
        {clubSession}
        <TrainingCompetitionDetails event={event} />
        <EventComments
          eventId={event.eventId}
          draft={draft}
          onDraft={setDraft}
        />
      </>
    );
  }
  if (event?.type === EVENT_TYPE.COMPETITION) {
    return <TrainingCompetitionDetails event={event} />;
  }
  if (event?.type === EVENT_TYPE.QUESTIONNAIRE) {
    return <QuestionnaireEventDetails event={event} />;
  }
  if (event?.type === EVENT_TYPE.NOTE) {
    return (
      <>
        {clubSession}
        <NoteDetails event={event} />
      </>
    );
  }
}
