import { z } from 'zod';

import { isTimeZone } from '../../../utils/date';
import { accentThemeSchema } from '../../accent-themes';
import { activityLayoutSchema } from '../core/activity-layout.dto';
import { calendarDisplaySchema } from '../core/calendar-display.dto';
import { coachDashboardSettingsSchema } from '../core/coach-dashboard-settings.dto';
import { hiddenActivityTracksSchema } from '../core/hidden-activity-tracks.dto';
import { unitSystemSchema } from '../core/unit-system.dto';
import { personNameSchema } from './person-name';
import { trainingProfileSchema } from './training-profile.dto';

export const updateAccountDtoSchema = trainingProfileSchema.extend({
  firstName: personNameSchema.optional(),
  lastName: personNameSchema.optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  /** The device's IANA time zone, which the app keeps up to date */
  timeZone: z.string().refine(isTimeZone, 'Unknown time zone').optional(),
  /** Push the evening before planned training sessions */
  trainingReminders: z.boolean().optional(),
  /** What the calendar shows */
  calendarDisplay: calendarDisplaySchema.optional(),
  /** Accent colour (Supporter perk); null: back to the default */
  accentTheme: accentThemeSchema.optional(),
  coachDashboard: coachDashboardSettingsSchema.optional(),
  /** Tracks hidden from activity charts, per sport */
  hiddenActivityTracks: hiddenActivityTracksSchema.optional(),
  /** Order of the sections of an activity; empty: the default */
  activityLayout: activityLayoutSchema.optional(),
  /** Onboarding tips and alerts about the account, by email */
  emailTips: z.boolean().optional(),
  /** Monthly recap by email */
  emailRecap: z.boolean().optional(),
  /** Questionnaires from the coach, by email (the push still comes) */
  emailQuestionnaires: z.boolean().optional(),
  /** Monday email: the past week, the form and the week to come */
  emailWeekly: z.boolean().optional(),
  /** Monday email to coaches: the athletes to look at */
  emailCoachWeekly: z.boolean().optional(),
  /** News about the project, Supporter included: the server dates the consent */
  emailNews: z.boolean().optional(),
  /** The server dates and counts the dismissal: there is no way back from it */
  supportReminderDismissed: z.literal(true).optional(),
  /** The app just showed a Supporter mention in context: the server dates it */
  supporterNudgeSeen: z.literal(true).optional(),
  /** The user closed the support campaign's banner: the server dates it */
  supportCampaignDismissed: z.literal(true).optional(),
  /** The user closed or followed the support card: the server dates it */
  supporterValueCardDismissed: z.literal(true).optional(),
  /** The app just showed the support campaign's letter: the server dates it */
  supportLetterSeen: z.literal(true).optional(),
  /** The athlete just opened their year review: the server dates it */
  yearReviewSeen: z.literal(true).optional(),
  /** The user closed or used Today's invitation card: the server dates it */
  inviteCardDismissed: z.literal(true).optional(),
  /** Units the app shows distances, weights and speeds in */
  unitSystem: unitSystemSchema.optional(),
});

export type UpdateAccountDto = z.infer<typeof updateAccountDtoSchema>;
