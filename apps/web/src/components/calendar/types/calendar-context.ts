import { Dispatch, SetStateAction } from 'react';

import {
  CalendarDayForm,
  CalendarDisplay,
  CalendarWeatherDay,
  CalendarWeekLoadSummary,
  Cycle,
  EVENT_TYPE,
  Event,
  MenstrualCalendarDay,
} from '@openathlete/shared';

import { CalendarView } from '../hooks/use-calendar-data';
import { COLORED_BY } from './filter';

export type CalendarContextType = {
  view: CalendarView;
  setView: (view: CalendarView) => void;
  weekStart: Date;
  goToWeek: (date: Date) => void;
  nextWeek: () => void;
  prevWeek: () => void;
  goToCurrentWeek: () => void;
  displayedMonth: Date;
  nextMonth: () => void;
  prevMonth: () => void;
  goToCurrentMonth: () => void;
  /** Shows the month, or in week view the week, holding the date */
  goToDate: (date: Date) => void;
  displayedWeeks: Date[][];
  createEvent: (date: Date, type: EVENT_TYPE) => void;
  createEventFromTemplate: (date: Date) => void;
  createEventWithAI: (date: Date) => void;
  /** Opens the import of a plan from a text or a picture, from that day */
  importPlan: (date: Date) => void;
  editEvent: (eventId: Event['eventId']) => void;
  /** Opens the keyboard shortcuts help */
  showShortcuts: () => void;
  events: Event[];
  openEventDetails: (eventId: Event['eventId']) => void;
  eventDetailsOpened: Event['eventId'] | null;
  filter: (event: Event) => boolean;
  setFilter: Dispatch<SetStateAction<(event: Event) => boolean>>;
  athleteId?: number;
  allowCreate: boolean;
  /** A coach looking at an athlete's calendar: they send questionnaires */
  canPlaceQuestionnaire: boolean;
  coloredBy: COLORED_BY | null;
  setColoredBy: (coloredBy: COLORED_BY | null) => void;
  weeklyLoadSummary: Record<string, CalendarWeekLoadSummary>;
  weeklyLoadSummaryLoading: boolean;
  estimatingEvents: Set<number>;
  /** What cards and summaries show, saved with the account */
  display: CalendarDisplay;
  updateDisplay: (
    change: (current: CalendarDisplay) => CalendarDisplay,
  ) => void;
  /** Load, form and wellness of each day, by date (YYYY-MM-DD) */
  dailyForm: Record<string, CalendarDayForm>;
  /** The A:C ratio is chosen and the CTL has enough history to divide by */
  acRatioShown: boolean;
  /**
   * The forecast at the athlete's place, by date (YYYY-MM-DD): today and the
   * six days after it. Empty for every other day, which the month and week
   * grids render nothing for.
   */
  weatherByDate: Record<string, CalendarWeatherDay>;
  /** The athlete's cycle day, by date (YYYY-MM-DD): on their own calendar only */
  menstrualByDate: Record<string, MenstrualCalendarDay>;
  /** Opens what they noted that day; absent unless they track their cycle */
  logMenstrualDay?: (day: Date) => void;
  /** Imports activity files dropped on a day; absent on others' calendars */
  importFiles?: (files: File[]) => void;
  /** Comments on each commented event of the range, by event id */
  commentCounts: Record<number, { count: number; unread: number }>;
  // Cycle management
  cycles: Cycle[];
  createCycle: (startDate: Date, endDate: Date) => void;
  editCycle: (cycleId: Cycle['cycleId']) => void;
  viewCycle: (cycleId: Cycle['cycleId']) => void;
  updateCycleDates: (cycleId: number, startDate: Date, endDate: Date) => void;
  // Drag selection state
  dragSelection: { startDate: Date; endDate: Date } | null;
  setDragSelection: (
    selection: { startDate: Date; endDate: Date } | null,
  ) => void;
  // Cycle resize state
  cycleResize: {
    cycleId: number;
    edge: 'start' | 'end';
    originalStart: Date;
    originalEnd: Date;
    currentStart: Date;
    currentEnd: Date;
  } | null;
  setCycleResize: (
    resize: {
      cycleId: number;
      edge: 'start' | 'end';
      originalStart: Date;
      originalEnd: Date;
      currentStart: Date;
      currentEnd: Date;
    } | null,
  ) => void;
};
