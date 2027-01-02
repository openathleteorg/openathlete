import { useAiTaskAvailable } from '@/api/ai-settings';
import { useGetMyAthleteQuery } from '@/api/athlete';
import { useDuplicateEventMutation } from '@/api/event';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { NO_CAPTURE, NO_CAPTURE_CLASS } from '@/utils/no-capture';
import { isFuture, startOfDay } from 'date-fns';
import {
  Activity,
  Award,
  CalendarPlus,
  ClipboardList,
  ClipboardPaste,
  ClipboardType,
  Droplet,
  FileText,
  PenLine,
  StickyNote,
  Users,
} from 'lucide-react';
import { ComponentProps, ComponentType } from 'react';
import { toast } from 'sonner';

import { AiTask, EVENT_TYPE, Feature } from '@openathlete/shared';

import { SupporterMark } from '../supporter-perks/locks';
import { ContextMenuItem, ContextMenuSeparator } from '../ui/context-menu';
import { DropdownMenuItem, DropdownMenuSeparator } from '../ui/dropdown-menu';
import { SparklesIcon } from '../ui/sparkles-icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { useEventClipboard } from './contexts/event-clipboard-context';
import { useCalendarContext } from './hooks/use-calendar-context';
import { noticePeriods } from './utils/period-notice';
import { periodOn } from './utils/period-on';

type ItemProps = Pick<
  ComponentProps<typeof DropdownMenuItem>,
  'onClick' | 'disabled' | 'children' | 'className'
>;

const MENUS = {
  context: {
    Item: ContextMenuItem as ComponentType<ItemProps>,
    Separator: ContextMenuSeparator,
  },
  dropdown: {
    Item: DropdownMenuItem as ComponentType<ItemProps>,
    Separator: DropdownMenuSeparator,
  },
};

/**
 * What can be planned on a day: the same items in the right-click menu,
 * the menu a simple click opens, and the calendar's Plan button.
 */
export function CalendarDayActions({
  day,
  menu,
  onAiSetupNeeded,
  onCopyToAthletes,
}: {
  day: Date;
  menu: keyof typeof MENUS;
  /** No AI model is available: lead to the AI settings */
  onAiSetupNeeded: () => void;
  /** Copies the day's plan to other athletes; absent when nothing to copy */
  onCopyToAthletes?: () => void;
}) {
  const { Item, Separator } = MENUS[menu];
  const {
    cycles,
    createEvent,
    createCycle,
    createEventFromTemplate,
    createEventWithAI,
    importPlan,
    athleteId,
    canPlaceQuestionnaire,
    logMenstrualDay,
  } = useCalendarContext();
  const { clipboard, hasClipboard } = useEventClipboard();
  const { data: myAthlete } = useGetMyAthleteQuery();
  const planImportFeature =
    athleteId && athleteId !== myAthlete?.athleteId
      ? Feature.AI_COACH_PLAN_PASTE
      : Feature.AI_PLAN_IMPORT;
  const planImport = useFeature(planImportFeature);
  const { available: hasAIAccess } = useAiTaskAvailable(
    AiTask.EVENT_GENERATION,
  );
  const duplicateEventMutation = useDuplicateEventMutation({
    onSuccess: (pasted) => {
      toast.success(m.event_created_successfully());
      noticePeriods([pasted], cycles);
    },
    onError: (error) => {
      if (!toastMissingTargets(error)) toast.error(m.failed_to_create_event());
    },
  });

  const paste = () => {
    if (!clipboard) return;
    const originalStartDate = new Date(clipboard.startDate);
    const originalEndDate = new Date(clipboard.endDate);
    const duration = originalEndDate.getTime() - originalStartDate.getTime();

    const newStartDate = new Date(day);
    newStartDate.setHours(
      originalStartDate.getHours(),
      originalStartDate.getMinutes(),
      originalStartDate.getSeconds(),
      originalStartDate.getMilliseconds(),
    );

    duplicateEventMutation.mutate({
      eventId: clipboard.eventId,
      body: {
        startDate: newStartDate,
        endDate: new Date(newStartDate.getTime() + duration),
      },
    });
  };

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <div>
            <Item disabled={!hasClipboard} onClick={paste}>
              <ClipboardPaste className="mr-2 h-4 w-4" />
              {m.paste()}
            </Item>
          </div>
        </TooltipTrigger>
        {!hasClipboard && (
          <TooltipContent>{m.nothing_to_paste()}</TooltipContent>
        )}
      </Tooltip>
      {onCopyToAthletes && (
        <Item onClick={onCopyToAthletes}>
          <Users className="mr-2 h-4 w-4" />
          {m.plan_for_athletes_day_action()}
        </Item>
      )}
      <Separator />
      <Item
        onClick={() =>
          hasAIAccess ? createEventWithAI(day) : onAiSetupNeeded()
        }
      >
        <SparklesIcon className="mr-2 h-4 w-4" />
        {m.create_with_ai()}
      </Item>
      {!planImport.hidden && (
        <Item onClick={() => importPlan(day)}>
          <ClipboardType className="mr-2 h-4 w-4" />
          {m.ai_plan_import_action()}
          {planImport.locked && (
            <SupporterMark
              feature={planImportFeature}
              className="ml-auto pl-3"
            />
          )}
        </Item>
      )}
      <Separator />
      <Item onClick={() => createEventFromTemplate(day)}>
        <FileText className="mr-2 h-4 w-4" />
        {m.set_a_template()}
      </Item>
      <Separator />
      <Item onClick={() => createEvent(day, EVENT_TYPE.TRAINING)}>
        <Activity className="mr-2 h-4 w-4" />
        {m.plan_a_training()}
      </Item>
      <Item onClick={() => createEvent(day, EVENT_TYPE.COMPETITION)}>
        <Award className="mr-2 h-4 w-4" />
        {m.plan_a_competition()}
      </Item>
      <Item onClick={() => createEvent(day, EVENT_TYPE.NOTE)}>
        <StickyNote className="mr-2 h-4 w-4" />
        {m.plan_a_note()}
      </Item>
      {canPlaceQuestionnaire && (
        <Item onClick={() => createEvent(day, EVENT_TYPE.QUESTIONNAIRE)}>
          <ClipboardList className="mr-2 h-4 w-4" />
          {m.plan_a_questionnaire()}
        </Item>
      )}
      <Item onClick={() => createEvent(day, EVENT_TYPE.ACTIVITY)}>
        <PenLine className="mr-2 h-4 w-4" />
        {m.event_dialog_plan_activity()}
      </Item>
      <Separator />
      {/* A period is otherwise made by dragging over days, which a finger
          cannot do and nothing on the page tells */}
      <Item onClick={() => createCycle(...periodOn(day))}>
        <CalendarPlus className="mr-2 h-4 w-4" />
        {m.plan_a_period()}
      </Item>
      {logMenstrualDay && !isFuture(startOfDay(day)) && (
        <div className={NO_CAPTURE_CLASS} {...NO_CAPTURE}>
          <Item onClick={() => logMenstrualDay(day)}>
            <Droplet className="mr-2 h-4 w-4" />
            {m.menstrual_log_day()}
          </Item>
        </div>
      )}
    </>
  );
}
