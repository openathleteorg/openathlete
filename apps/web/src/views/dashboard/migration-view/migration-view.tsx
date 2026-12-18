import { useMigrationImportsQuery } from '@/api/migration';
import { Button } from '@/components/ui/button';
import { Loader } from '@/components/ui/loader';
import { PageTitle } from '@/components/ui/page-title';
import { useAppBar } from '@/hooks/use-app-bar';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import {
  MIGRATION_CHOICES,
  formatImportDate,
  isMigrationRunning,
  migrationSourceLabel,
  migrationStatusLabel,
} from '@/utils/migration';
import { cn } from '@/utils/shadcn';
import { ChevronRight, Plus } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  SettingsPanel,
  SettingsSection,
} from '../settings-view/settings-section';
import { MigrationImportPanel } from './migration-import-panel';
import { MigrationWizard, type MigrationWizardStep } from './migration-wizard';

// Every control of the page reaches 44 px on a phone, as in the settings
const TOUCH_TARGETS =
  'max-md:[&_button:not([role])]:min-h-11 max-md:[&_[data-slot=select-trigger]]:h-11';

const PREVIOUS_STEP: Record<MigrationWizardStep, MigrationWizardStep | null> = {
  source: null,
  guide: 'source',
  target: 'guide',
  upload: 'guide',
};

const idParam = (value: string | null) =>
  value && /^\d+$/.test(value) ? Number.parseInt(value, 10) : undefined;

/**
 * Bring plans, library and metrics from another platform: choose it, export,
 * send, check the preview, import. Imports run in the background, so the
 * page also lists the earlier ones and reopens any of them.
 */
export function MigrationView() {
  const posthog = usePostHog();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const openedId = idParam(searchParams.get('import'));
  // The onboarding opens it on the coach's tool
  const initialChoice = MIGRATION_CHOICES.find(
    (choice) => choice === searchParams.get('source'),
  );
  const [step, setStep] = useState<MigrationWizardStep>(
    initialChoice ? 'guide' : 'source',
  );
  // The wizard restarts from scratch for each new import
  const [wizardKey, setWizardKey] = useState(0);
  const { data: imports = [], isPending } = useMigrationImportsQuery();

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    posthog?.capture(AnalyticsEvent.migration_opened, {
      from: searchParams.get('from') ?? undefined,
    });
  }, [posthog, searchParams]);

  const openImport = (migrationImportId: number) =>
    setSearchParams({ import: String(migrationImportId) });

  const startOver = () => {
    setSearchParams({});
    setStep('source');
    setWizardKey((key) => key + 1);
  };

  // The phone's back arrow walks the steps back before leaving the page
  const previous = openedId === undefined ? PREVIOUS_STEP[step] : null;
  const appBar = useMemo(
    () => ({
      title: m.migration_title(),
      back: true,
      onBack:
        openedId !== undefined
          ? startOver
          : previous
            ? () => setStep(previous)
            : () => navigate(-1),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openedId, previous],
  );
  useAppBar(appBar);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 p-4 md:p-8">
      <header className="space-y-1 px-1">
        <PageTitle desktopOnly>{m.migration_title()}</PageTitle>
        <p className="text-sm text-pretty text-muted-foreground">
          {m.migration_description()}
        </p>
      </header>

      <div className={cn('space-y-3', TOUCH_TARGETS)}>
        {openedId !== undefined ? (
          <MigrationImportPanel
            key={openedId}
            migrationImportId={openedId}
            onRestart={startOver}
            onHandOver={() => {
              setSearchParams({ source: 'OTHER' });
              setStep('guide');
              setWizardKey((key) => key + 1);
            }}
          />
        ) : (
          <>
            {previous && (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 max-md:hidden"
                onClick={() => setStep(previous)}
              >
                {m.migration_back()}
              </Button>
            )}
            <MigrationWizard
              key={wizardKey}
              step={step}
              initialChoice={initialChoice}
              onStepChange={setStep}
              onUploaded={(migrationImportId) => {
                setStep('source');
                setWizardKey((key) => key + 1);
                openImport(migrationImportId);
              }}
            />
          </>
        )}
      </div>

      {(isPending || imports.length > 0) && (
        <SettingsSection
          title={m.migration_history_title()}
          action={
            openedId !== undefined ? (
              <Button
                variant="outline"
                className="min-h-11"
                onClick={startOver}
                data-migration-new
              >
                <Plus className="size-4" />
                {m.migration_new()}
              </Button>
            ) : undefined
          }
        >
          {isPending ? (
            <div className="flex justify-center py-6">
              <Loader />
            </div>
          ) : (
            <SettingsPanel data-migration-history>
              {imports.map((item) => (
                <button
                  key={item.migrationImportId}
                  type="button"
                  onClick={() => openImport(item.migrationImportId)}
                  aria-current={
                    item.migrationImportId === openedId ? 'true' : undefined
                  }
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none aria-[current]:bg-muted/50"
                >
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-sm font-medium">
                      {migrationSourceLabel(item.source)}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {formatImportDate(item.createdAt)} ·{' '}
                      {migrationStatusLabel(item.status)}
                    </span>
                  </span>
                  {isMigrationRunning(item.status) && <Loader size="sm" />}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </SettingsPanel>
          )}
        </SettingsSection>
      )}
    </div>
  );
}
