import {
  type ActivityFeedbackQuestion as PrismaActivityFeedbackQuestion,
  type ActivitySegment as PrismaActivitySegment,
  type Athlete as PrismaAthlete,
  type AthleteInjury as PrismaAthleteInjury,
  type AthleteSettings as PrismaAthleteSettings,
  ConnectorProvider as PrismaConnectorProvider,
  type Cycle as PrismaCycle,
  type Equipment as PrismaEquipment,
  Event as PrismaEvent,
  type EventActivity as PrismaEventActivity,
  type EventCompetition as PrismaEventCompetition,
  type EventNote as PrismaEventNote,
  type EventTemplate as PrismaEventTemplate,
  type EventTemplateFolder as PrismaEventTemplateFolder,
  type EventTraining as PrismaEventTraining,
  type Record as PrismaRecord,
  type TrainingZone as PrismaTrainingZone,
  type TrainingZoneValue as PrismaTrainingZoneValue,
  type User as PrismaUser,
  UserRole as PrismaUserRole,
  type Workout as PrismaWorkout,
  type WorkoutRepeat as PrismaWorkoutRepeat,
  type WorkoutStep as PrismaWorkoutStep,
  type WorkoutStepTarget as PrismaWorkoutStepTarget,
} from '@openathlete/database';

import type { CompetitionLink } from '../types/dtos/core/competition-details.dto';
import type { RecordingMetadata } from '../types/dtos/core/recording-metadata.dto';
import {
  EQUIPMENT_TYPE,
  EVENT_TYPE,
  INJURY_STATUS,
  SPORT_TYPE,
} from '../types/misc';

export type UserRole = PrismaUserRole;

export type ConnectorProvider = PrismaConnectorProvider;

export type TrainingZone = PrismaTrainingZone;

export type TrainingZoneValue = PrismaTrainingZoneValue;

export interface User extends PrismaUser {
  roles: UserRole[];
  athlete?: Athlete;
}

export type Record = PrismaRecord;

export interface Equipment extends PrismaEquipment {
  type: EQUIPMENT_TYPE;
  sports: SPORT_TYPE[];
}

export interface Athlete extends PrismaAthlete {
  user?: User;
  settings?: AthleteSettings;
}

export type AthleteSettings = PrismaAthleteSettings;

export interface WorkoutStep extends PrismaWorkoutStep {
  targets: WorkoutStepTarget[];
  activitySegments: ActivitySegment[];
  repeatParent?: WorkoutRepeat;
  repeatBlock?: WorkoutRepeat;
}

export interface WorkoutRepeat extends PrismaWorkoutRepeat {
  step: WorkoutStep;
  childSteps: WorkoutStep[];
}

export interface WorkoutStepTarget extends PrismaWorkoutStepTarget {
  step: WorkoutStep;
}

export interface Workout extends PrismaWorkout {
  steps: WorkoutStep[];
}

/**
 * The activity done for a planned session, as events are listed: enough to
 * open it and grade the session against the plan.
 */
export type LinkedActivity = Pick<
  ActivityEvent,
  'eventId' | 'movingTime' | 'distance'
>;

export type TrainingEvent = Omit<PrismaEventTraining, 'sport' | 'objectives'> &
  Omit<PrismaEvent, 'type' | 'sport'> & {
    type: EVENT_TYPE.TRAINING;
    objectives?: PrismaEventTraining['objectives'];
    sport: SPORT_TYPE;
    relatedActivity?: LinkedActivity;
    workout?: Workout;
  };

export type CompetitionEvent = Omit<PrismaEvent, 'type' | 'sport'> &
  Omit<PrismaEventCompetition, 'sport' | 'links'> & {
    type: EVENT_TYPE.COMPETITION;
    sport: SPORT_TYPE;
    links: CompetitionLink[];
    relatedActivity?: LinkedActivity;
  };

export type NoteEvent = PrismaEventNote &
  Omit<PrismaEvent, 'type'> & {
    type: EVENT_TYPE.NOTE;
  };

/**
 * A coach's questionnaire placed in the calendar. Its name is the
 * questionnaire's title; the questions and answers are read apart.
 */
export type QuestionnaireEvent = Omit<PrismaEvent, 'type'> & {
  type: EVENT_TYPE.QUESTIONNAIRE;
  questionnaireId: number;
  /** The club the coach placed it for, whose coaches read the answers */
  clubId: number | null;
  answeredAt: Date | null;
  score: number | null;
};

export interface ActivitySegment extends PrismaActivitySegment {
  workoutStep?: WorkoutStep;
}

export type ActivityFeedbackQuestion = PrismaActivityFeedbackQuestion;

/** Pain the AI read in the athlete's answers about an activity. */
export type ActivityInjuryNote = Pick<
  PrismaAthleteInjury,
  'athleteInjuryId' | 'location' | 'painScore' | 'context'
> & { status: INJURY_STATUS };

/** The training or race an activity was linked to, as the plan it followed */
export interface PlannedSession {
  type: EVENT_TYPE.TRAINING | EVENT_TYPE.COMPETITION;
  eventId: number;
  name: string;
  objectives?: TrainingEvent['objectives'];
  goalDuration: number | null;
  goalDistance: number | null;
  workout?: Workout;
}

export type ActivityEvent = Omit<
  PrismaEvent,
  'type' | 'activity' | 'training' | 'competition' | 'note' | 'questionnaire'
> &
  Omit<PrismaEventActivity, 'event' | 'sport' | 'recordingMetadata'> & {
    recordingMetadata?: RecordingMetadata | null;
    type: EVENT_TYPE.ACTIVITY;
    sport: SPORT_TYPE;
    records?: Record[];
    equipment?: Equipment;
    /** Every equipment carried by the activity, when read with the include */
    equipmentAssignments?: {
      equipmentId: number;
      equipment: Pick<Equipment, 'equipmentId' | 'name' | 'type'>;
    }[];
    segments?: ActivitySegment[];
    feedbackQuestions?: ActivityFeedbackQuestion[];
    extractedInjuries?: ActivityInjuryNote[];
    /** TRIMP of the activity, null until it is processed */
    trainingLoad?: number | null;
    /** Only when the activity is read on its own */
    plannedSession?: PlannedSession;
    /** The file it was imported from can be downloaded; for one event only */
    originalFileFormat?: 'FIT' | 'GPX' | 'TCX';
  };

export type Event =
  | TrainingEvent
  | CompetitionEvent
  | NoteEvent
  | ActivityEvent
  | QuestionnaireEvent;

export interface EventTemplate extends PrismaEventTemplate {
  event?: Event;
  folder?: EventTemplateFolder;
}

export interface EventTemplateFolder extends PrismaEventTemplateFolder {
  _count?: {
    eventTemplates: number;
    childFolders: number;
  };
}

export interface Cycle extends PrismaCycle {
  athlete?: Athlete;
}
