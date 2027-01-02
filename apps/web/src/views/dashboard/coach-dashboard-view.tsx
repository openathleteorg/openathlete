import {
  useCoachDashboardQuery,
  useCoachGettingStartedQuery,
} from '@/api/coach';
import { useCurrentSubscription, useSupporterBadges } from '@/api/subscription';
import { useGetMeQuery } from '@/api/user';
import {
  GroupFilterOption,
  useGroupFilterOptions,
} from '@/components/clubs/use-group-filter';
import { ColumnCell } from '@/components/coach-dashboard/coach-dashboard-cells';
import {
  alertText,
  columnLabel,
  firstName,
  formTone,
  formToneClass,
  formatSeconds,
  readinessLevelLabel,
} from '@/components/coach-dashboard/coach-dashboard-format';
import { CoachHomeMobile } from '@/components/coach-dashboard/coach-home-mobile';
import { CompareAthletesDialog } from '@/components/coach-dashboard/compare-athletes-dialog';
import { ConnectReminder } from '@/components/coach-dashboard/connect-reminder';
import { CustomMetricsDialog } from '@/components/coach-dashboard/custom-metrics-dialog';
import {
  ReadinessLevel,
  readinessLevelOf,
  summarizeGroup,
} from '@/components/coach-dashboard/group-summary';
import { ReadinessDetails } from '@/components/coach-dashboard/readiness';
import { ThresholdsDialog } from '@/components/coach-dashboard/thresholds-dialog';
import { useCoachColumns } from '@/components/coach-dashboard/use-coach-columns';
import {
  CoachChecklist,
  CoachStartCards,
} from '@/components/coach/coach-getting-started';
import { CoachRosterLine } from '@/components/coach/coach-roster-line';
import { CoachLimitNotice } from '@/components/coach/coach-trial';
import {
  AddDemoAthlete,
  DemoAthleteNotice,
  DemoBadge,
} from '@/components/coach/demo-athlete';
import { useCoachStartDialogs } from '@/components/coach/use-coach-start-dialogs';
import { GarminAttribution } from '@/components/garmin-attribution/garmin-attribution';
import { useSideBySideAccess } from '@/components/side-by-side/use-side-by-side-access';
import { useFeaturePaywall } from '@/components/supporter-perks/feature-paywall';
import { ButtonLock, SupporterMark } from '@/components/supporter-perks/locks';
import { SupporterBadge } from '@/components/supporter-perks/supporter-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { MetricTile } from '@/components/ui/metric-tile';
import { PageTitle } from '@/components/ui/page-title';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ScreenSkeleton } from '@/components/ui/screen-skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/ui/status-badge';
import { Switch } from '@/components/ui/switch';
import { useFeature } from '@/hooks/use-feature';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Columns2,
  Columns3,
  Eye,
  MessageCircle,
  NotebookPen,
  Ruler,
  SlidersHorizontal,
  TableProperties,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  CoachDashboardAthleteRowDto,
  CoachDashboardColumn,
  Feature,
  gettingStartedDone,
} from '@openathlete/shared';

type Row = CoachDashboardAthleteRowDto;

type PeriodType = 'week' | 'month' | 'year';

function getPeriodDates(period: PeriodType): { start: Date; end: Date } {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date();

  switch (period) {
    case 'week':
      start.setDate(end.getDate() - 6); // Last 7 days
      break;
    case 'month':
      start.setMonth(end.getMonth() - 1);
      break;
    case 'year':
      start.setFullYear(end.getFullYear() - 1);
      break;
  }

  start.setHours(0, 0, 0, 0);
  return { start, end };
}

const name = (row: Row) =>
  `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim() || row.email || '';

const athletePath = (page: 'calendar' | 'metrics' | 'notes', row: Row) =>
  `${getPath(['dashboard', page])}/${row.athleteId}`;

/** An athlete who just joined: say so, and where a coach starts with them */
function NewAthleteBadge({ row }: { row: Row }) {
  return row.isNew ? (
    <Badge data-new-athlete>{m.coach_new_athlete_badge()}</Badge>
  ) : null;
}

function FirstSessionLink({ row }: { row: Row }) {
  return row.isNew ? (
    <Link
      to={athletePath('calendar', row)}
      className="text-xs font-medium text-primary underline-offset-2 hover:underline max-md:flex max-md:min-h-11 max-md:items-center"
    >
      {m.coach_new_athlete_plan()}
    </Link>
  ) : null;
}

function Actions({ row }: { row: Row }) {
  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        size="icon"
        className="max-md:size-11"
        asChild
        title={m.view_calendar()}
      >
        <Link to={athletePath('calendar', row)} aria-label={m.view_calendar()}>
          <Calendar className="h-4 w-4" />
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="max-md:size-11"
        asChild
        title={m.metrics()}
      >
        <Link to={athletePath('metrics', row)} aria-label={m.metrics()}>
          <Activity className="h-4 w-4" />
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="max-md:size-11"
        asChild
        title={m.coach_notes()}
      >
        <Link to={athletePath('notes', row)} aria-label={m.coach_notes()}>
          <NotebookPen className="h-4 w-4" />
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        asChild
        title={m.messages()}
        className="relative max-md:size-11"
      >
        <Link to={getPath(['dashboard', 'messages'])} aria-label={m.messages()}>
          <MessageCircle className="h-4 w-4" />
          {row.unreadMessages > 0 && (
            <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-2xs leading-4 text-primary-foreground">
              {row.unreadMessages}
            </span>
          )}
        </Link>
      </Button>
    </div>
  );
}

/** How the athletes shown did over the period, all together */
function GroupTiles({ rows, label }: { rows: Row[]; label: string }) {
  const summary = summarizeGroup(rows);
  const tone =
    summary.averageTsb === null ? null : formTone(summary.averageTsb);
  return (
    <section aria-label={label} className="space-y-2" data-group-summary>
      <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <MetricTile label={m.athletes()} value={summary.athletes} />
        <MetricTile
          label={m.coach_column_sessions()}
          value={`${summary.completedSessions}/${summary.plannedSessions}`}
          caption={
            summary.compliancePercent === null
              ? undefined
              : `${summary.compliancePercent}${m.percent_symbol()}`
          }
        />
        <MetricTile
          label={m.coach_column_volume()}
          value={formatSeconds(summary.completedTime)}
        />
        <MetricTile
          label={m.coach_group_average_form()}
          value={
            summary.averageTsb === null
              ? '–'
              : `${
                  summary.averageTsb > 0 ? '+' : ''
                }${summary.averageTsb.toFixed(0)}`
          }
          valueClassName={cn(tone && formToneClass[tone])}
        />
        <MetricTile
          label={m.coach_group_to_watch()}
          value={summary.toWatch}
          className="col-span-2 sm:col-span-1"
        />
      </div>
    </section>
  );
}

/** Each group side by side, to pick the one that needs a look */
function GroupsOverview({
  rows,
  groups,
  onSelect,
}: {
  rows: Row[];
  groups: GroupFilterOption[];
  onSelect: (value: string) => void;
}) {
  // Groups of a single club or of the coach alone need no club name
  const oneSource = new Set(groups.map((group) => group.club)).size <= 1;
  return (
    <Card data-groups-overview>
      <CardHeader>
        <CardTitle className="text-base">{m.coach_groups_overview()}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {groups.map((group) => {
            const summary = summarizeGroup(
              rows.filter((row) => group.athleteIds.has(row.athleteId)),
            );
            return (
              <li key={group.value}>
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-wrap items-center gap-x-4 gap-y-1 py-2 text-left text-sm hover:bg-muted/40"
                  onClick={() => onSelect(group.value)}
                  data-groups-overview-row={group.label}
                >
                  {/* Its own line on a phone, where the figures follow */}
                  <span className="min-w-0 flex-1 truncate font-medium max-sm:basis-full">
                    {oneSource ? group.name : group.label}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {m.coach_group_athletes({ count: summary.athletes })}
                  </span>
                  <span className="tabular-nums">
                    {summary.compliancePercent === null
                      ? '–'
                      : `${summary.compliancePercent}${m.percent_symbol()}`}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatSeconds(summary.completedTime)}
                  </span>
                  {summary.toWatch > 0 && (
                    <Badge variant="outline">
                      <AlertTriangle className="size-3" />
                      {summary.toWatch}
                    </Badge>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

const READINESS_ORDER: ReadinessLevel[] = ['alert', 'watch', 'ok', 'unknown'];

/** How many athletes are in each state today; a click keeps only those */
function ReadinessSummary({
  rows,
  filter,
  onFilter,
}: {
  rows: Row[];
  filter: ReadinessLevel | null;
  onFilter: (level: ReadinessLevel | null) => void;
}) {
  const counts = summarizeGroup(rows).readiness;
  if (!counts) return null;
  return (
    <section
      aria-label={m.readiness_group_title()}
      className="flex items-center gap-2 max-md:scrollbar-hide max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:py-0.5 md:flex-wrap"
      data-readiness-summary
    >
      <h2 className="text-muted-foreground text-sm font-medium max-md:sr-only">
        {m.readiness_group_title()}
      </h2>
      {READINESS_ORDER.map((level) => (
        <button
          key={level}
          type="button"
          aria-pressed={filter === level}
          disabled={counts[level] === 0 && filter !== level}
          onClick={() => onFilter(filter === level ? null : level)}
          className={cn(
            'focus-visible:ring-ring inline-flex min-h-11 shrink-0 items-center rounded-full focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 md:min-h-8',
            filter === level && 'ring-foreground/40 ring-2',
          )}
          data-readiness-filter={level}
        >
          <StatusBadge tone={level}>
            {readinessLevelLabel(level)}
            <span className="tabular-nums">· {counts[level]}</span>
          </StatusBadge>
        </button>
      ))}
      {filter && (
        <Button
          variant="ghost"
          size="sm"
          className="max-md:min-h-11"
          onClick={() => onFilter(null)}
        >
          {m.readiness_filter_clear()}
        </Button>
      )}
    </section>
  );
}

function Watchlist({ rows }: { rows: Row[] }) {
  const units = useUnits();
  const flagged = rows.filter(
    (row) => row.alerts.length > 0 || row.unreadMessages > 0,
  );
  return (
    <Card data-coach-watchlist>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="h-4 w-4" />
          {m.coach_watch_title()}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {flagged.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-status-ok" aria-hidden />
            {m.coach_watch_none()}
          </p>
        ) : (
          <ul className="divide-y">
            {flagged.map((row) => (
              <li
                key={row.athleteId}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
              >
                <Link
                  to={athletePath('calendar', row)}
                  // A finger-sized target on a phone
                  className="inline-flex items-center font-medium hover:underline max-md:min-h-11"
                >
                  {name(row)}
                </Link>
                {row.alerts.map((alert, index) =>
                  alert.type === 'threshold' ? (
                    // Opens the metric, to see where the value comes from
                    <Badge
                      key={`${alert.type}-${index}`}
                      variant="outline"
                      data-coach-alert={alert.type}
                      className="border-status-alert/40 text-status-alert h-auto max-w-full whitespace-normal max-md:py-1.5"
                      asChild
                    >
                      <Link to={athletePath('metrics', row)}>
                        {alertText(alert, units.unitSystem)}
                      </Link>
                    </Badge>
                  ) : (
                    <Badge
                      key={`${alert.type}-${index}`}
                      variant="outline"
                      data-coach-alert={alert.type}
                      className={cn(
                        'h-auto max-w-full whitespace-normal',
                        (alert.type === 'pain' ||
                          (alert.type === 'baseline' &&
                            alert.level === 'alert')) &&
                          'border-status-alert/40 text-status-alert',
                        alert.type === 'baseline' &&
                          alert.level === 'watch' &&
                          'border-status-watch/40 text-status-watch',
                      )}
                    >
                      {alert.type === 'baseline' &&
                        (alert.level === 'alert' ? (
                          <AlertTriangle className="size-3" aria-hidden />
                        ) : (
                          <Eye className="size-3" aria-hidden />
                        ))}
                      {alert.type === 'baseline' && (
                        <span className="sr-only">
                          {readinessLevelLabel(alert.level)},
                        </span>
                      )}
                      {alertText(alert, units.unitSystem)}
                    </Badge>
                  ),
                )}
                {row.alerts.map(
                  (alert) =>
                    alert.type === 'not_connected' && (
                      <ConnectReminder
                        key="connect-reminder"
                        athleteId={row.athleteId}
                        name={name(row)}
                        remindedAt={alert.remindedAt}
                      />
                    ),
                )}
                {row.unreadMessages > 0 && (
                  <Badge variant="secondary">
                    {m.coach_unread_messages({ count: row.unreadMessages })}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const PERIOD_LABEL: Record<PeriodType, () => string> = {
  week: m.week,
  month: m.month,
  year: m.year,
};

export function CoachDashboardView() {
  const isMobile = useIsMobile();
  const [period, setPeriod] = useState<PeriodType>('week');
  const { start, end } = getPeriodDates(period);
  const [comparePrevious, setComparePrevious] = useState(false);
  const columnsFeature = useFeature(Feature.COACH_COLUMNS);
  const compareFeature = useFeature(Feature.COACH_COMPARE);
  const readinessTool = useFeature(Feature.COACH_READINESS);
  const customTool = useFeature(Feature.CUSTOM_METRICS);
  const thresholdsFeature = useFeature(Feature.COACH_THRESHOLDS);
  const bulkFeature = useFeature(Feature.COACH_BULK_MEASURES);
  const reportFeature = useFeature(Feature.COACH_READINESS);
  const paywall = useFeaturePaywall();
  const { data, isLoading } = useCoachDashboardQuery(
    start,
    end,
    undefined,
    comparePrevious && compareFeature.available,
  );
  const { settings, updateSettings, offeredColumns, customColumns, columns } =
    useCoachColumns();
  const toggleColumn = (column: CoachDashboardColumn) =>
    updateSettings((current) => ({
      ...current,
      columns: current.columns.includes(column)
        ? current.columns.filter((value) => value !== column)
        : [...current.columns, column],
    }));
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const togglePicked = (athleteId: number) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(athleteId)) next.delete(athleteId);
      else next.add(athleteId);
      return next;
    });
  const [comparing, setComparing] = useState(false);
  const [showingTools, setShowingTools] = useState(false);
  const [editingThresholds, setEditingThresholds] = useState(false);
  const [editingMeasures, setEditingMeasures] = useState(false);
  const groupOptions = useGroupFilterOptions();
  const [groupFilter, setGroupFilter] = useState('all');
  // A tapped alert notification opens that athlete's state of the day
  const [searchParams, setSearchParams] = useSearchParams();
  const readinessParam = Number(searchParams.get('readiness'));
  const closeReadiness = () =>
    setSearchParams(
      (params) => {
        params.delete('readiness');
        return params;
      },
      { replace: true },
    );
  const [readinessFilter, setReadinessFilter] = useState<ReadinessLevel | null>(
    null,
  );
  const selectedGroup = groupOptions.find(
    (option) => option.value === groupFilter,
  );
  const allRows = data?.athletes ?? [];
  const noRealAthlete = allRows.every((row) => row.demo);
  // Before a first real athlete a lock sells nothing: the group tools stay
  // out of sight. Not the readiness column, open on the demo athlete.
  const quiet = (tool: typeof columnsFeature) =>
    noRealAthlete && tool.locked
      ? { ...tool, locked: false, hidden: true }
      : tool;
  const columnsTool = quiet(columnsFeature);
  const compareTool = quiet(compareFeature);
  const bulkTool = quiet(bulkFeature);
  const reportTool = quiet(reportFeature);
  const sideBySide = useSideBySideAccess();
  const thresholdsTool = quiet(thresholdsFeature);
  const measuresTool = quiet(customTool);
  const badges = useSupporterBadges(
    allRows.flatMap((row) => (row.userId ? [row.userId] : [])),
  );
  const groupRows = selectedGroup
    ? allRows.filter((row) => selectedGroup.athleteIds.has(row.athleteId))
    : allRows;
  const rows = readinessFilter
    ? groupRows.filter((row) => readinessLevelOf(row) === readinessFilter)
    : groupRows;
  const { isPending: subscriptionPending } = useCurrentSubscription();
  const { data: me } = useGetMeQuery();
  const currentTool = me?.coachCurrentTool ?? null;
  const startDialogs = useCoachStartDialogs(currentTool);
  // The coach's getting-started emails link to the invitation and the help
  const openParam = searchParams.get('open');
  const { openInvite, openHelp } = startDialogs;
  useEffect(() => {
    if (openParam !== 'invite' && openParam !== 'help') return;
    if (openParam === 'invite') openInvite();
    else openHelp();
    setSearchParams(
      (params) => {
        params.delete('open');
        return params;
      },
      { replace: true },
    );
  }, [openParam, openInvite, openHelp, setSearchParams]);
  const {
    data: steps,
    isLoading: stepsLoading,
    isPending: stepsPending,
  } = useCoachGettingStartedQuery({
    enabled: !isLoading,
  });
  // Stays until every step is done, then leaves for good
  const demoRow = allRows.find((row) => row.demo);
  const checklist = steps && !gettingStartedDone(steps) && (
    <CoachChecklist
      steps={steps}
      currentTool={currentTool}
      firstAthleteId={allRows.find((row) => !row.demo)?.athleteId}
      demoAthlete={
        demoRow && {
          athleteId: demoRow.athleteId,
          name: demoRow.firstName ?? m.coach_demo_badge(),
        }
      }
      onInvite={startDialogs.openInvite}
    />
  );

  // Once the first invitation left, the choice is made: the checklist alone
  // says what comes next
  const startCards = !stepsLoading && !steps?.invited && (
    <CoachStartCards
      currentTool={currentTool}
      onInvite={startDialogs.openInvite}
      onHelp={startDialogs.openHelp}
    />
  );

  const inviteButton = !startCards && (
    <Button onClick={startDialogs.openInvite} data-coach-invite>
      <UserPlus className="h-4 w-4" />
      {m.coach_start_invite_action()}
    </Button>
  );
  const groupSelect = groupOptions.length > 0 && (
    <Select value={groupFilter} onValueChange={setGroupFilter}>
      <SelectTrigger
        className="w-48 max-w-full"
        aria-label={m.groups_filter_label()}
        data-group-filter
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{m.groups_filter_all()}</SelectItem>
        {groupOptions.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  // Buttons side by side on a large screen, a list in a sheet on a phone
  const tools = (
    <>
      {columnsTool.locked ? (
        // The columns already chosen stay; choosing is a coach tool
        <Button
          variant="outline"
          data-coach-columns
          onClick={() => paywall.open(Feature.COACH_COLUMNS, 'coach_dashboard')}
        >
          <Columns3 className="h-4 w-4" />
          {m.coach_columns()}
          <ButtonLock feature={Feature.COACH_COLUMNS} />
        </Button>
      ) : columnsTool.hidden ? null : (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" data-coach-columns>
              <Columns3 className="h-4 w-4" />
              {m.coach_columns()}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-1">
            {offeredColumns.map((column) =>
              column === 'readiness' && readinessTool.locked ? (
                // Choosing it is the readiness tool; a click explains it
                <button
                  key={column}
                  type="button"
                  className="flex min-h-9 w-full items-center justify-between gap-2 text-left text-sm"
                  onClick={() =>
                    paywall.open(Feature.COACH_READINESS, 'coach_columns')
                  }
                  data-locked-column={column}
                >
                  {columnLabel(column, customColumns.get(column))}
                  <ButtonLock feature={Feature.COACH_READINESS} />
                </button>
              ) : (
                <label
                  key={column}
                  className="flex min-h-9 cursor-pointer items-center gap-2 text-sm"
                >
                  <Checkbox
                    checked={settings.columns.includes(column)}
                    onCheckedChange={() => toggleColumn(column)}
                  />
                  {columnLabel(column, customColumns.get(column))}
                </label>
              ),
            )}
          </PopoverContent>
        </Popover>
      )}
      {/* What is set keeps running and shows inside; adding is a coach
              tool, and the lock says so before the click */}
      {!thresholdsTool.hidden && (
        <Button
          variant="outline"
          onClick={() => setEditingThresholds(true)}
          data-coach-thresholds
        >
          <Bell className="h-4 w-4" />
          {m.coach_thresholds_button()}
          {thresholdsTool.locked && (
            <ButtonLock feature={Feature.COACH_THRESHOLDS} />
          )}
        </Button>
      )}
      {!measuresTool.hidden && (
        <Button
          variant="outline"
          onClick={() => setEditingMeasures(true)}
          data-custom-metrics-button
        >
          <Ruler className="h-4 w-4" />
          {m.custom_metrics_button()}
          {measuresTool.locked && (
            <ButtonLock feature={Feature.CUSTOM_METRICS} />
          )}
        </Button>
      )}
      {bulkTool.locked ? (
        <Button
          variant="outline"
          data-bulk-measures-button
          onClick={() =>
            paywall.open(Feature.COACH_BULK_MEASURES, 'coach_dashboard')
          }
        >
          <TableProperties className="h-4 w-4" />
          {m.bulk_button()}
          <ButtonLock feature={Feature.COACH_BULK_MEASURES} />
        </Button>
      ) : bulkTool.hidden ? null : (
        <Button variant="outline" asChild data-bulk-measures-button>
          <Link to={getPath(['dashboard', 'coachMeasures'])}>
            <TableProperties className="h-4 w-4" />
            {m.bulk_button()}
          </Link>
        </Button>
      )}
      {reportTool.locked ? (
        <Button
          variant="outline"
          data-staff-report-button
          onClick={() =>
            paywall.open(Feature.COACH_READINESS, 'coach_dashboard')
          }
        >
          <ClipboardList className="h-4 w-4" />
          {m.staff_report_button()}
          <ButtonLock feature={Feature.COACH_READINESS} />
        </Button>
      ) : reportTool.hidden ? null : (
        <Button variant="outline" asChild data-staff-report-button>
          <Link to={getPath(['dashboard', 'coachReport'])}>
            <ClipboardList className="h-4 w-4" />
            {m.staff_report_button()}
          </Link>
        </Button>
      )}
      {sideBySide.hidden ? null : sideBySide.locked ? (
        <Button
          variant="outline"
          data-side-by-side-button
          onClick={() =>
            paywall.open(Feature.COACH_SIDE_BY_SIDE, 'coach_dashboard')
          }
        >
          <Columns2 className="h-4 w-4" />
          {m.side_by_side_button()}
          <ButtonLock feature={Feature.COACH_SIDE_BY_SIDE} />
        </Button>
      ) : (
        <Button variant="outline" asChild data-side-by-side-button>
          <Link to={getPath(['dashboard', 'coachSideBySide'])}>
            <Columns2 className="h-4 w-4" />
            {m.side_by_side_button()}
          </Link>
        </Button>
      )}
      <Button variant="outline" asChild>
        <Link to={getPath(['dashboard', 'notes'])}>
          <NotebookPen className="h-4 w-4" />
          {m.coach_notes()}
        </Link>
      </Button>
    </>
  );
  const periodSelect = (
    <Select
      value={period}
      onValueChange={(value) => setPeriod(value as PeriodType)}
    >
      <SelectTrigger className="w-35">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="week">{m.week()}</SelectItem>
        <SelectItem value="month">{m.month()}</SelectItem>
        <SelectItem value="year">{m.year()}</SelectItem>
      </SelectContent>
    </Select>
  );
  const compareSwitch = !compareTool.hidden && (
    <label className="flex items-center gap-2 text-sm">
      <Switch
        checked={comparePrevious && compareTool.available}
        onCheckedChange={(next) =>
          compareTool.available
            ? setComparePrevious(next)
            : paywall.open(Feature.COACH_COMPARE, 'coach_dashboard')
        }
        data-compare-previous
      />
      {m.coach_compare_previous()}
      {compareTool.locked && <SupporterMark feature={Feature.COACH_COMPARE} />}
    </label>
  );

  const readinessSummary = (
    <ReadinessSummary
      rows={groupRows}
      filter={readinessFilter}
      onFilter={setReadinessFilter}
    />
  );
  const groupsOverview = !selectedGroup && groupOptions.length > 0 && (
    <GroupsOverview
      rows={allRows}
      groups={groupOptions}
      onSelect={setGroupFilter}
    />
  );

  // Shown whole on a phone: each part arriving late would push the list down
  if (isMobile && (isLoading || stepsPending || subscriptionPending)) {
    return <ScreenSkeleton />;
  }

  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <CoachLimitNotice />
      <DemoAthleteNotice rows={allRows} />
      {isMobile ? (
        <>
          <div className="flex items-center gap-2" data-coach-phone-bar>
            {groupSelect || <div className="flex-1" />}
            {inviteButton}
            <Button
              variant="outline"
              size="icon"
              className="size-11 shrink-0"
              aria-label={m.coach_tools()}
              title={m.coach_tools()}
              onClick={() => setShowingTools(true)}
              data-coach-tools
            >
              <SlidersHorizontal className="size-5" />
            </Button>
          </div>
          <Dialog open={showingTools} onOpenChange={setShowingTools}>
            <DialogContent data-coach-tools-sheet>
              <DialogTitle>{m.coach_tools()}</DialogTitle>
              <div className="flex items-center justify-between gap-3">
                {periodSelect}
                {compareSwitch}
              </div>
              {/* A tool opens its own window over the list, not over this one.
                  The columns are picked right here */}
              <div
                className="flex flex-col gap-2 [&>a]:justify-start [&>button]:justify-start"
                onClick={(event) => {
                  const target = event.target as HTMLElement;
                  if (
                    event.currentTarget.contains(target) &&
                    target.closest('a,button') &&
                    !target.closest('[data-coach-columns]')
                  ) {
                    setShowingTools(false);
                  }
                }}
              >
                {tools}
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <PageTitle>{m.coach_dashboard()}</PageTitle>
              <p className="text-muted-foreground">
                {m.coach_dashboard_title()}
              </p>
              <CoachRosterLine />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* One click away once the start cards left: most coaches stop
              at their first athlete */}
              {inviteButton}
              {groupSelect}
              {tools}
              {periodSelect}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {compareSwitch}
            {picked.size > 0 && (
              <div className="flex items-center gap-2">
                {!compareTool.hidden && (
                  <Button
                    size="sm"
                    disabled={picked.size < 2}
                    onClick={() =>
                      compareTool.available
                        ? setComparing(true)
                        : paywall.open(
                            Feature.COACH_COMPARE,
                            'coach_compare_athletes',
                          )
                    }
                    data-compare-athletes-button
                  >
                    {m.coach_compare_athletes({ count: picked.size })}
                    {compareTool.locked && (
                      <ButtonLock feature={Feature.COACH_COMPARE} />
                    )}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPicked(new Set())}
                >
                  {m.plan_for_athletes_clear()}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
      <CompareAthletesDialog
        open={comparing}
        onClose={() => setComparing(false)}
        rows={allRows.filter((row) => picked.has(row.athleteId))}
      />
      {(() => {
        const target = allRows.find((row) => row.athleteId === readinessParam);
        if (!target || 'locked' in target.readiness) return null;
        return (
          <Dialog open onOpenChange={(next) => !next && closeReadiness()}>
            <DialogContent className="sm:max-w-md" data-readiness-dialog>
              <DialogTitle className="sr-only">
                {m.readiness_open({ name: firstName(target) })}
              </DialogTitle>
              <ReadinessDetails row={target} readiness={target.readiness} />
            </DialogContent>
          </Dialog>
        );
      })()}
      {startDialogs.dialogs}
      <CustomMetricsDialog
        open={editingMeasures}
        onClose={() => setEditingMeasures(false)}
      />
      <ThresholdsDialog
        open={editingThresholds}
        onClose={() => setEditingThresholds(false)}
      />

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : allRows.length === 0 ? (
        // Nobody to watch yet: "nothing to report" would say everyone trained
        <div className="flex flex-col gap-6">
          {startCards}
          {checklist}
          <AddDemoAthlete />
        </div>
      ) : (
        <>
          {/* The demo athlete is no reason to stop inviting the real ones */}
          {noRealAthlete && startCards}
          {checklist}
          {isMobile ? (
            <>
              <CoachHomeMobile
                rows={rows}
                groupRows={groupRows}
                periodLabel={PERIOD_LABEL[period]()}
                filters={readinessSummary}
                badges={badges}
              />
              {groupsOverview}
              <CoachRosterLine />
            </>
          ) : (
            <>
              {groupOptions.length > 0 && (
                <GroupTiles
                  rows={groupRows}
                  label={selectedGroup?.label ?? m.groups_filter_all()}
                />
              )}
              {groupsOverview}
              {readinessSummary}
              <Watchlist rows={rows} />

              {/* Wide screens: one row per athlete, no horizontal scroll */}
              <div className="rounded-lg border">
                <table className="w-full table-fixed text-sm" data-coach-table>
                  <colgroup>
                    <col className="w-10" />
                    <col />
                    {columns.map((column) => (
                      <col key={column} className="w-28" />
                    ))}
                    {/* Four 36px icon buttons and the cell padding */}
                    <col className="w-40" />
                  </colgroup>
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="px-2 py-3 font-medium">
                        <span className="sr-only">
                          {m.coach_compare_select()}
                        </span>
                      </th>
                      <th className="px-2 py-3 font-medium">{m.athlete()}</th>
                      {columns.map((column) => (
                        <th
                          key={column}
                          className="px-2 py-3 font-medium"
                          data-coach-column={column}
                        >
                          {columnLabel(column, customColumns.get(column))}
                        </th>
                      ))}
                      <th className="px-2 py-3 font-medium sr-only">
                        {m.actions()}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.athleteId}
                        className="border-b last:border-0 hover:bg-muted/40"
                        data-coach-row={name(row)}
                      >
                        <td className="px-2 py-3">
                          <Checkbox
                            checked={picked.has(row.athleteId)}
                            onCheckedChange={() => togglePicked(row.athleteId)}
                            aria-label={m.coach_compare_pick({
                              name: name(row),
                            })}
                          />
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex min-w-0 items-center gap-1 font-medium">
                            <span className="truncate">{name(row)}</span>
                            <SupporterBadge
                              show={!!row.userId && badges.has(row.userId)}
                            />
                            {row.demo && <DemoBadge />}
                            <NewAthleteBadge row={row} />
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {row.email}
                          </div>
                          <FirstSessionLink row={row} />
                        </td>
                        {columns.map((column) => (
                          <td key={column} className="px-2 py-3">
                            <ColumnCell
                              column={column}
                              row={row}
                              custom={customColumns.get(column)}
                            />
                          </td>
                        ))}
                        <td className="px-2 py-3">
                          <Actions row={row} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      <GarminAttribution athleteId="any" />
    </div>
  );
}
