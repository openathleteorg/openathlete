import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useInstanceInfoQuery } from '@/api/instance';
import {
  useConfirmMigrationImportMutation,
  useMigrationImportQuery,
  useUndoMigrationImportMutation,
} from '@/api/migration';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/loader';
import { useUserRoles } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { getPath } from '@/routes/paths';
import { AnalyticsEvent } from '@/utils/analytics-events';
import {
  formatImportDate,
  migrationPhase,
  migrationSourceLabel,
  migrationUnreadableLabel,
  migrationWarningLabel,
} from '@/utils/migration';
import { Undo2 } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import {
  MIGRATION_STATUS,
  MigrationFailure,
  MigrationImportDto,
  MigrationPreviewDto,
  MigrationReportDto,
} from '@openathlete/shared';

import {
  SettingsPanel,
  SettingsRow,
  SettingsRowsSkeleton,
  SettingsSection,
} from '../settings-view/settings-section';

type Kind = 'sessions' | 'activities' | 'templates' | 'folders' | 'metrics';
const KINDS: Kind[] = [
  'sessions',
  'activities',
  'templates',
  'folders',
  'metrics',
];
const KIND_LABELS: Record<Kind, () => string> = {
  sessions: () => m.migration_kind_sessions(),
  activities: () => m.migration_kind_activities(),
  templates: () => m.migration_kind_templates(),
  folders: () => m.migration_kind_folders(),
  metrics: () => m.migration_kind_metrics(),
};

const NO_COUNT = { new: 0, existing: 0 };

// Previews and reports made before archives brought activities lack them
const previewCount = (preview: MigrationPreviewDto, kind: Kind) =>
  preview[kind] ?? NO_COUNT;
const reportCount = (counts: MigrationReportDto['created'], kind: Kind) =>
  counts[kind] ?? 0;
/** The kinds of the preview or report, without activities when it has none */
const kindsOf = (hasActivities: boolean) =>
  hasActivities ? KINDS : KINDS.filter((kind) => kind !== 'activities');

const formatNumber = (value: number) =>
  new Intl.NumberFormat(getLocale()).format(value);

/** A YYYY-MM-DD day, as the user reads dates */
const formatDay = (day: string) =>
  new Intl.DateTimeFormat(getLocale(), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** A message in the middle of the page, with a spinner while it works */
function StatusMessage({
  title,
  body,
  busy,
  children,
}: {
  title: string;
  body: string;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <SettingsPanel padded className="space-y-3" role="status">
      <div className="flex items-start gap-3">
        {busy && <Loader size="sm" className="mt-0.5 shrink-0" />}
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-sm text-pretty text-muted-foreground">{body}</p>
        </div>
      </div>
      {children}
    </SettingsPanel>
  );
}

function useTargetLabel(item: MigrationImportDto) {
  const isCoach = useUserRoles()?.includes('COACH') ?? false;
  const { data: athletes = [] } = useGetMyCoachedAthletesQuery({
    enabled: isCoach && item.athleteId !== null,
  });
  if (item.athleteId === null) return m.migration_target_library_only();
  const athlete = athletes.find(
    (candidate) => candidate.athleteId === item.athleteId,
  );
  return athlete?.user
    ? m.migration_target_into_athlete({
        name: `${athlete.user.firstName} ${athlete.user.lastName}`.trim(),
      })
    : m.migration_target_into_mine();
}

function Warnings({ warnings }: { warnings: MigrationPreviewDto['warnings'] }) {
  if (warnings.length === 0) return null;
  return (
    <SettingsSection
      title={m.migration_warnings_title()}
      description={m.migration_warnings_help()}
    >
      <SettingsPanel data-migration-warnings>
        {warnings.map((warning) => (
          <SettingsRow
            key={warning.code}
            title={migrationWarningLabel(warning.code)}
            description={
              warning.examples.length > 0
                ? m.migration_warning_examples({
                    examples: warning.examples.join(' · '),
                  })
                : undefined
            }
          >
            <span className="text-sm text-muted-foreground tabular-nums">
              {formatNumber(warning.count)}
            </span>
          </SettingsRow>
        ))}
      </SettingsPanel>
    </SettingsSection>
  );
}

function Preview({
  item,
  preview,
}: {
  item: MigrationImportDto;
  preview: MigrationPreviewDto;
}) {
  const posthog = usePostHog();
  const confirm = useConfirmMigrationImportMutation();
  const target = useTargetLabel(item);
  const nothingNew = KINDS.every(
    (kind) => previewCount(preview, kind).new === 0,
  );
  const newActivities = previewCount(preview, 'activities').new > 0;

  const run = () =>
    confirm.mutate(item.migrationImportId, {
      onSuccess: () =>
        posthog?.capture(AnalyticsEvent.migration_confirmed, {
          source: item.source,
        }),
      onError: () => toast.error(m.migration_confirm_failed()),
    });

  return (
    <div className="space-y-6">
      <SettingsSection
        title={m.migration_preview_title()}
        description={
          preview.firstDate && preview.lastDate
            ? `${target} · ${m.migration_preview_dates({
                from: formatDay(preview.firstDate),
                to: formatDay(preview.lastDate),
              })}`
            : target
        }
      >
        <SettingsPanel data-migration-preview>
          {kindsOf(
            (preview.activities?.new ?? 0) +
              (preview.activities?.existing ?? 0) >
              0,
          ).map((kind) => (
            <SettingsRow
              key={kind}
              title={KIND_LABELS[kind]()}
              description={
                previewCount(preview, kind).existing > 0
                  ? m.migration_preview_existing({
                      count: formatNumber(previewCount(preview, kind).existing),
                    })
                  : undefined
              }
            >
              <span className="text-sm font-medium tabular-nums">
                {formatNumber(previewCount(preview, kind).new)}
              </span>
            </SettingsRow>
          ))}
        </SettingsPanel>
        {newActivities && (
          <p className="px-1 text-sm text-pretty text-muted-foreground">
            {m.migration_activities_known()}
          </p>
        )}
      </SettingsSection>

      {preview.unreadableCount > 0 && (
        <SettingsSection
          title={m.migration_unreadable_title()}
          description={m.migration_preview_partial({
            count: formatNumber(preview.unreadableCount),
          })}
        >
          {preview.unreadable.length > 0 && (
            <SettingsPanel>
              {preview.unreadable.map((file) => (
                <SettingsRow
                  key={`${file.file}-${file.reason}`}
                  title={<span className="break-all">{file.file}</span>}
                  description={migrationUnreadableLabel(file.reason)}
                />
              ))}
            </SettingsPanel>
          )}
        </SettingsSection>
      )}

      <Warnings warnings={preview.warnings} />

      {nothingNew && (
        <p className="px-1 text-sm text-muted-foreground">
          {m.migration_preview_nothing()}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          className="min-h-11 max-sm:w-full"
          disabled={nothingNew || confirm.isPending}
          onClick={run}
          data-migration-confirm
        >
          {m.migration_confirm()}
        </Button>
      </div>
    </div>
  );
}

function Report({
  item,
  report,
  undoing,
  onUndo,
}: {
  item: MigrationImportDto;
  report: MigrationReportDto;
  undoing: boolean;
  onUndo: () => void;
}) {
  const posthog = usePostHog();
  const undo = useUndoMigrationImportMutation();
  const [asking, setAsking] = useState(false);
  const target = useTargetLabel(item);

  const run = () =>
    undo.mutate(item.migrationImportId, {
      onSuccess: () => {
        posthog?.capture(AnalyticsEvent.migration_undone, {
          source: item.source,
        });
        setAsking(false);
        onUndo();
      },
      onError: () => toast.error(m.migration_undo_failed()),
    });

  return (
    <div className="space-y-6">
      <SettingsSection title={m.migration_done_title()} description={target}>
        <SettingsPanel data-migration-report>
          {kindsOf(
            (report.created.activities ?? 0) +
              (report.skipped.activities ?? 0) >
              0,
          ).map((kind) => (
            <SettingsRow
              key={kind}
              title={KIND_LABELS[kind]()}
              description={
                reportCount(report.skipped, kind) > 0
                  ? m.migration_report_skipped({
                      count: formatNumber(reportCount(report.skipped, kind)),
                    })
                  : undefined
              }
            >
              <span className="text-sm font-medium tabular-nums">
                {formatNumber(reportCount(report.created, kind))}
              </span>
            </SettingsRow>
          ))}
        </SettingsPanel>
        {report.failed.length > 0 && (
          <p className="px-1 text-sm text-destructive">
            {m.migration_report_failed({
              count: formatNumber(report.failed.length),
            })}
          </p>
        )}
        {report.unreadableCount > 0 && (
          <p className="px-1 text-sm text-pretty text-muted-foreground">
            {m.migration_report_partial({
              count: formatNumber(report.unreadableCount),
            })}
          </p>
        )}
      </SettingsSection>

      <Warnings warnings={report.warnings} />

      {undoing ? (
        <StatusMessage
          busy
          title={m.migration_undoing()}
          body={m.migration_undoing_body()}
        />
      ) : (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="min-h-11 text-destructive-foreground"
            onClick={() => setAsking(true)}
            data-migration-undo
          >
            <Undo2 className="size-4" />
            {m.migration_undo()}
          </Button>
          {item.athleteId !== null && (
            <Button asChild className="min-h-11">
              <Link to={getPath(['dashboard', 'calendar'])}>
                {m.migration_open_calendar()}
              </Link>
            </Button>
          )}
        </div>
      )}

      <ConfirmAction
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={run}
        title={m.migration_undo_title()}
        message={m.migration_undo_message()}
        confirmText={m.migration_undo()}
        isLoading={undo.isPending}
      />
    </div>
  );
}

/** One import, from the reading of the export to its report */
export function MigrationImportPanel({
  migrationImportId,
  onRestart,
  onHandOver,
}: {
  migrationImportId: number;
  onRestart: () => void;
  /** Starts a new import handed to the instance's team */
  onHandOver: () => void;
}) {
  const { data: instance } = useInstanceInfoQuery();
  const withTeam = !!instance?.migrationHelp;
  // Asked to undo: the import stays DONE until the job removed everything
  const [undoRequested, setUndoRequested] = useState(false);
  const {
    data: item,
    isPending,
    isError,
  } = useMigrationImportQuery(migrationImportId, { undoing: undoRequested });

  if (isPending) return <SettingsRowsSkeleton count={4} />;
  if (isError || !item) {
    return (
      <StatusMessage
        title={m.migration_not_found()}
        body={m.migration_not_found_body()}
      >
        <Button variant="outline" className="min-h-11" onClick={onRestart}>
          {m.migration_new()}
        </Button>
      </StatusMessage>
    );
  }

  const heading = (
    <p className="px-1 text-sm text-muted-foreground">
      {migrationSourceLabel(item.source)} · {formatImportDate(item.createdAt)}
    </p>
  );

  const body = (() => {
    switch (migrationPhase(item.status)) {
      case 'analyzing':
        return (
          <StatusMessage
            busy
            title={m.migration_analyzing_title()}
            body={m.migration_analyzing_body()}
          />
        );
      case 'preview':
        return item.preview ? (
          <Preview item={item} preview={item.preview} />
        ) : (
          <SettingsRowsSkeleton count={4} />
        );
      case 'importing':
        return (
          <StatusMessage
            busy
            title={m.migration_importing_title()}
            body={m.migration_importing_body()}
          />
        );
      case 'done':
        return item.report ? (
          <Report
            item={item}
            report={item.report}
            undoing={undoRequested && item.status === MIGRATION_STATUS.DONE}
            onUndo={() => setUndoRequested(true)}
          />
        ) : null;
      case 'review':
        // A self-hosted instance has no team to promise
        return withTeam ? (
          <StatusMessage
            title={m.migration_review_title()}
            body={
              item.assisted
                ? m.migration_review_assisted_body()
                : m.migration_review_body()
            }
          />
        ) : (
          <StatusMessage
            title={m.migration_review_self_title()}
            body={m.migration_review_self_body()}
          />
        );
      case 'failed':
        return (
          <StatusMessage
            title={m.migration_failed_title()}
            body={failureMessage(item.failure)}
          >
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="min-h-11"
                onClick={onRestart}
              >
                {m.migration_new()}
              </Button>
              {withTeam && (
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={onHandOver}
                >
                  {m.migration_failed_team()}
                </Button>
              )}
            </div>
          </StatusMessage>
        );
      case 'undone':
        return (
          <StatusMessage
            title={m.migration_undone_title()}
            body={m.migration_undone_body()}
          />
        );
    }
  })();

  return (
    <div className="space-y-3" data-migration-import={item.status}>
      {heading}
      {body}
    </div>
  );
}

/** What the user can do about a failure; the generic text otherwise */
function failureMessage(failure: MigrationFailure | null): string {
  switch (failure) {
    case 'archive_too_large':
      return m.migration_failed_too_large();
    case 'api_key_refused':
      return m.migration_failed_key_refused();
    case 'files_expired':
      return m.migration_failed_expired();
    default:
      return m.migration_failed_body();
  }
}
