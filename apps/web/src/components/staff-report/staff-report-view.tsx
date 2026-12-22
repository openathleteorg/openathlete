import { useStaffReportQuery } from '@/api/coach';
import {
  readinessLevelLabel,
  signalDetail,
  signalTitle,
  signalValueFormatter,
} from '@/components/coach-dashboard/coach-dashboard-format';
import { GarminAttributionText } from '@/components/garmin-attribution/garmin-attribution';
import { Button } from '@/components/ui/button';
import { MetricTile } from '@/components/ui/metric-tile';
import { PageTitle } from '@/components/ui/page-title';
import { SectionLabel } from '@/components/ui/section-label';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAppBar } from '@/hooks/use-app-bar';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  ReadinessSignalDto,
  StaffReportAthleteDto,
  StaffReportCountsDto,
  StaffReportDto,
  StaffReportMoveDto,
  isoWeekOf,
  isoWeekStart,
} from '@openathlete/shared';

const LEVELS = ['alert', 'watch', 'ok', 'unknown'] as const;

const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

const fullName = (athlete: StaffReportAthleteDto) =>
  [athlete.firstName, athlete.lastName].filter(Boolean).join(' ') ||
  `#${athlete.athleteId}`;

const isFlagged = (athlete: StaffReportAthleteDto) =>
  athlete.level === 'alert' || athlete.level === 'watch';

const hasTraining = (athlete: StaffReportAthleteDto) =>
  athlete.missed > 0 || athlete.loadRise !== null || athlete.answers > 0;

export function StaffReportView() {
  const [params, setParams] = useSearchParams();
  const week = params.get('week');
  const { data: report, isLoading, isError } = useStaffReportQuery(week);
  const appBar = useMemo(
    () => ({ title: m.staff_report_title(), back: true }),
    [],
  );
  useAppBar(appBar);

  const goTo = (target: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('week', target);
      return next;
    });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <PageTitle desktopOnly>{m.staff_report_title()}</PageTitle>
          {report && <WeekLine report={report} />}
        </div>
        {report && (
          <div className="no-print flex items-center gap-2">
            <WeekNavigation report={report} onChange={goTo} />
            <Button
              variant="outline"
              className="max-sm:h-11"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              {m.monitoring_print()}
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : isError || !report ? (
        <p className="text-sm text-muted-foreground" role="alert">
          {m.staff_report_error()}
        </p>
      ) : report.athletes.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {m.staff_report_no_athletes()}
        </p>
      ) : (
        <ReportBody report={report} />
      )}
    </div>
  );
}

function WeekLine({ report }: { report: StaffReportDto }) {
  const locale = getLocale();
  const day = (key: string) =>
    new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      // The year once, unless the week straddles two
      year:
        key === report.to || key.slice(0, 4) !== report.to.slice(0, 4)
          ? 'numeric'
          : undefined,
      timeZone: 'UTC',
    });
  return (
    <p className="text-sm text-muted-foreground" data-staff-report-week>
      {m.staff_report_week({ from: day(report.from), to: day(report.to) })}
      {' · '}
      {m.staff_report_as_of({ date: day(report.asOf) })}
    </p>
  );
}

function WeekNavigation({
  report,
  onChange,
}: {
  report: StaffReportDto;
  onChange: (week: string) => void;
}) {
  const monday = isoWeekStart(report.week) ?? report.from;
  const previous = isoWeekOf(shiftDay(monday, -7));
  const nextMonday = shiftDay(monday, 7);
  // A week to come has nothing to report yet
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon"
        className="max-sm:size-11"
        aria-label={m.staff_report_previous()}
        title={m.staff_report_previous()}
        onClick={() => onChange(previous)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="max-sm:size-11"
        aria-label={m.staff_report_next()}
        title={m.staff_report_next()}
        disabled={nextMonday > today}
        onClick={() => onChange(isoWeekOf(nextMonday))}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

function CountTiles({ counts }: { counts: StaffReportCountsDto }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {LEVELS.map((level) => (
        <MetricTile
          key={level}
          label={readinessLevelLabel(level)}
          value={counts[level]}
          valueClassName={
            level === 'alert'
              ? 'text-status-alert'
              : level === 'watch'
                ? 'text-status-watch'
                : undefined
          }
        />
      ))}
    </div>
  );
}

function ReportBody({ report }: { report: StaffReportDto }) {
  const byId = new Map(
    report.athletes.map((athlete) => [athlete.athleteId, athlete]),
  );
  const sections = report.groups.length
    ? report.groups.map((group) => ({
        key: String(group.athleteGroupId ?? 'none'),
        title: group.name ?? m.staff_report_no_group(),
        counts: group.counts,
        athletes: group.athleteIds.map((id) => byId.get(id)!),
      }))
    : [
        {
          key: 'all',
          title: null,
          counts: report.counts,
          athletes: report.athletes,
        },
      ];
  const moved = report.athletes.filter((athlete) => athlete.moves.length);
  const training = report.athletes.filter(hasTraining);

  return (
    <>
      <section className="flex flex-col gap-3">
        <SectionLabel>{m.staff_report_state()}</SectionLabel>
        <CountTiles counts={report.counts} />
        {sections.map((section) => (
          <div key={section.key} className="print-section flex flex-col gap-2">
            {section.title && (
              <h3 className="text-sm font-semibold">
                {section.title}{' '}
                <span className="font-normal text-muted-foreground">
                  ·{' '}
                  {LEVELS.filter((level) => section.counts[level] > 0)
                    .map(
                      (level) =>
                        `${readinessLevelLabel(level)} ${section.counts[level]}`,
                    )
                    .join(' · ')}
                </span>
              </h3>
            )}
            <StateTable
              athletes={section.athletes.filter(isFlagged)}
              asOf={report.asOf}
            />
          </div>
        ))}
      </section>

      <section className="print-section flex flex-col gap-3">
        <SectionLabel>{m.staff_report_moves()}</SectionLabel>
        {moved.length ? (
          <Table data-staff-report-moves>
            <TableHeader>
              <TableRow>
                <TableHead className="sm:w-48">
                  {m.staff_report_athlete()}
                </TableHead>
                <TableHead>{m.staff_report_changes()}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {moved.map((athlete) => (
                <TableRow key={athlete.athleteId}>
                  <TableCell>
                    <AthleteLink athlete={athlete} />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <MoveList moves={athlete.moves} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">
            {m.staff_report_no_moves()}
          </p>
        )}
      </section>

      <section className="print-section flex flex-col gap-3">
        <SectionLabel>{m.staff_report_training()}</SectionLabel>
        {training.length ? (
          <Table data-staff-report-training>
            <TableHeader>
              <TableRow>
                <TableHead className="w-48">
                  {m.staff_report_athlete()}
                </TableHead>
                <TableHead className="text-right">
                  {m.staff_report_missed()}
                </TableHead>
                <TableHead className="text-right">
                  {m.staff_report_load_rise()}
                </TableHead>
                <TableHead className="text-right">
                  {m.staff_report_answers()}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {training.map((athlete) => (
                <TableRow key={athlete.athleteId}>
                  <TableCell>
                    <AthleteLink athlete={athlete} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {athlete.missed || '–'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {athlete.loadRise === null
                      ? '–'
                      : `+${Math.round(athlete.loadRise * 100).toLocaleString(getLocale())} %`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {athlete.answers || '–'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">
            {m.staff_report_no_training()}
          </p>
        )}
      </section>

      {report.garmin && <GarminAttributionText kind="insights" />}
    </>
  );
}

function AthleteLink({ athlete }: { athlete: StaffReportAthleteDto }) {
  const name = fullName(athlete);
  return (
    <Link
      to={`${getPath(['dashboard', 'monitoring', 'root'])}/${athlete.athleteId}`}
      className="relative inline-block font-medium underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 hover:underline"
      aria-label={m.staff_report_follow_up({ name })}
    >
      {name}
    </Link>
  );
}

function ReasonList({ reasons }: { reasons: ReadinessSignalDto[] }) {
  const { unitSystem } = useUnits();
  return (
    <ul className="flex flex-col gap-0.5">
      {reasons.map((signal, index) => {
        const detail = signalDetail(signal, unitSystem);
        return (
          <li key={index}>
            {signalTitle(signal)}
            {detail && (
              <span className="text-muted-foreground"> · {detail}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function StateTable({
  athletes,
  asOf,
}: {
  athletes: StaffReportAthleteDto[];
  asOf: string;
}) {
  if (!athletes.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {m.staff_report_none_flagged()}
      </p>
    );
  }
  const badge = (athlete: StaffReportAthleteDto) => (
    <StatusBadge tone={athlete.level} className="print-color-exact">
      {readinessLevelLabel(athlete.level)}
    </StatusBadge>
  );
  return (
    <div data-staff-report-state data-as-of={asOf}>
      {/* A phone has no room for three columns: one athlete per block */}
      <ul className="flex flex-col divide-y text-sm sm:hidden print:hidden">
        {athletes.map((athlete) => (
          <li key={athlete.athleteId} className="flex flex-col gap-1 py-2">
            <div className="flex items-center justify-between gap-2">
              <AthleteLink athlete={athlete} />
              {badge(athlete)}
            </div>
            <ReasonList reasons={athlete.reasons} />
          </li>
        ))}
      </ul>
      <div className="hidden sm:block print:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-48">{m.staff_report_athlete()}</TableHead>
              <TableHead className="w-36">{m.staff_report_level()}</TableHead>
              <TableHead>{m.staff_report_reasons()}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {athletes.map((athlete) => (
              <TableRow key={athlete.athleteId}>
                <TableCell>
                  <AthleteLink athlete={athlete} />
                </TableCell>
                <TableCell>{badge(athlete)}</TableCell>
                <TableCell className="whitespace-normal">
                  <ReasonList reasons={athlete.reasons} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function MoveList({ moves }: { moves: StaffReportMoveDto[] }) {
  const { unitSystem } = useUnits();
  const locale = getLocale();
  const weight = signalValueFormatter(
    { metricType: 'WEIGHT', unit: 'kg' },
    unitSystem,
  );
  const text = (move: StaffReportMoveDto) => {
    switch (move.kind) {
      case 'weight':
        return m.staff_report_move_weight({
          change: `${move.change > 0 ? '+' : '−'}${(Math.abs(move.change) * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}`,
          value: weight(move.to),
        });
      case 'hrv_low':
        return m.staff_report_move_hrv_low();
      case 'pain':
        return m.staff_report_move_pain({
          location: move.location,
          score: Math.round(move.painScore),
        });
      case 'questionnaires':
        return m.staff_report_move_questionnaires({
          answered: move.answered,
          total: move.total,
        });
    }
  };
  return (
    <ul className="flex flex-col gap-0.5">
      {moves.map((move, index) => (
        <li key={index}>{text(move)}</li>
      ))}
    </ul>
  );
}
