import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useInstanceInfoQuery } from '@/api/instance';
import { useCreateMigrationImportMutation } from '@/api/migration';
import { MigrationHelpWithUs } from '@/components/coach/migration-help';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useUserRoles } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { isCapacitor } from '@/utils/capacitor';
import {
  MIGRATION_CHOICES,
  MIGRATION_FILE_EXTENSIONS,
  type MigrationChoice,
  checkMigrationFiles,
  migrationFilesProblemLabel,
  migrationSourceLabel,
  migrationTakesApiKey,
} from '@/utils/migration';
import {
  type MigrationPick,
  droppedFiles,
  folderFiles,
  looseFiles,
  needsZip,
  pickSize,
  zipPicks,
} from '@/utils/migration-files';
import { ChevronRight, FileUp, FolderUp, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { DragEvent, FormEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { MIGRATION_SOURCE } from '@openathlete/shared';

import {
  SettingsPanel,
  SettingsSection,
} from '../settings-view/settings-section';
import { MigrationGuide } from './migration-guide';

export type MigrationWizardStep = 'source' | 'guide' | 'target' | 'upload';

/** `me`, `library`, or the id of an athlete the coach follows */
type Target = 'me' | 'library' | number;

const targetValue = (target: Target) => String(target);
const parseTarget = (value: string): Target =>
  value === 'me' || value === 'library' ? value : Number(value);

const choiceLabel = (choice: MigrationChoice) =>
  choice === 'OTHER'
    ? m.migration_source_other()
    : migrationSourceLabel(choice);

const CHOICE_HINTS: Record<MigrationChoice, () => string> = {
  [MIGRATION_SOURCE.TRAININGPEAKS]: () => m.migration_source_tp_hint(),
  [MIGRATION_SOURCE.INTERVALS_ICU]: () => m.migration_source_intervals_hint(),
  [MIGRATION_SOURCE.STRAVA]: () => m.migration_source_strava_hint(),
  [MIGRATION_SOURCE.GARMIN]: () => m.migration_source_garmin_hint(),
  [MIGRATION_SOURCE.FILES]: () => m.migration_source_files_hint(),
  OTHER: () => m.migration_source_other_hint(),
};

/** A folder or a long list goes as one zip, so only its size counts */
const checkPicks = (picks: MigrationPick[], anyType: boolean) =>
  needsZip(picks)
    ? checkMigrationFiles([{ name: 'export.zip', size: pickSize(picks) }])
    : checkMigrationFiles(
        picks.map((pick) => pick.files[0].file),
        anyType,
      );

const megabytes = (bytes: number) =>
  new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(
    bytes / 1024 / 1024,
  );

interface Props {
  step: MigrationWizardStep;
  /** Already chosen, the wizard opens on its guide */
  initialChoice?: MigrationChoice;
  onStepChange: (step: MigrationWizardStep) => void;
  /** The import was sent: the page shows it */
  onUploaded: (migrationImportId: number) => void;
}

/**
 * Choose the platform, read how to export from it, choose whose calendar
 * receives it, then send the export
 */
export function MigrationWizard({
  step,
  initialChoice,
  onStepChange,
  onUploaded,
}: Props) {
  const roles = useUserRoles();
  const isCoach = roles?.includes('COACH') ?? false;
  const isAthlete = roles?.includes('ATHLETE') ?? false;
  const posthog = usePostHog();
  const [choice, setChoice] = useState<MigrationChoice | null>(
    initialChoice ?? null,
  );
  const [target, setTarget] = useState<Target>(isAthlete ? 'me' : 'library');
  const [picks, setPicks] = useState<MigrationPick[]>([]);
  // Dropped on the first step: the server recognises the platform
  const [direct, setDirect] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const create = useCreateMigrationImportMutation();
  // The instance's team takes what we cannot read; off on a self-hosted one
  const { data: instance } = useInstanceInfoQuery();
  const withTeam = !!instance?.migrationHelp;
  const [handOver, setHandOver] = useState(false);
  const [note, setNote] = useState('');

  // Only coaches choose: an athlete's export goes to their own calendar
  const { data: athletes = [] } = useGetMyCoachedAthletesQuery({
    enabled: isCoach,
  });
  const people: Target[] = [
    ...(isAthlete ? (['me'] as const) : []),
    ...athletes.map((athlete) => athlete.athleteId),
  ];
  // An account archive holds activities and metrics only: nothing for a
  // library, unless the coach has no one else to send it to
  const accountArchive =
    choice === MIGRATION_SOURCE.STRAVA || choice === MIGRATION_SOURCE.GARMIN;
  const targets: Target[] = isCoach
    ? accountArchive && people.length > 0
      ? people
      : [...people, 'library']
    : ['me'];
  const chosen = targets.includes(target) ? target : targets[0];
  const choosesTarget = targets.length > 1;

  // Without a team, "other" only points to the calendar import
  const steps: MigrationWizardStep[] = (
    choice === 'OTHER' && !withTeam
      ? (['source', 'guide'] as const)
      : choosesTarget
        ? (['source', 'guide', 'target', 'upload'] as const)
        : (['source', 'guide', 'upload'] as const)
  ).filter((item) => !(direct && item === 'guide'));
  const index = steps.indexOf(step);
  const next = () => onStepChange(steps[index + 1]);

  const source =
    choice === 'OTHER' ? (withTeam ? MIGRATION_SOURCE.OTHER : null) : choice;
  const takesApiKey = source !== null && migrationTakesApiKey(source);
  // An unknown platform always goes to the team
  const assisted = withTeam && !takesApiKey && (choice === 'OTHER' || handOver);

  const choose = (picked: MigrationChoice) => {
    setChoice(picked);
    setPicks([]);
    setDirect(false);
    setApiKey('');
    setHandOver(false);
    setNote('');
    setProblem(null);
    posthog?.capture(AnalyticsEvent.migration_source_chosen, {
      source: picked,
    });
    onStepChange('guide');
  };

  const sending = progress !== null || zipping;

  const addPicks = (added: MigrationPick[], fromStart = false) => {
    if (added.length === 0) return;
    const byName = new Map(
      (fromStart ? [] : picks).map((pick) => [pick.name, pick]),
    );
    for (const pick of added) byName.set(pick.name, pick);
    const all = [...byName.values()];
    setPicks(all);
    const found = checkPicks(all, assisted);
    setProblem(found ? migrationFilesProblemLabel(found) : null);
    // The same file can be picked again after its removal
    if (fileInput.current) fileInput.current.value = '';
    if (folderInput.current) folderInput.current.value = '';
    if (fromStart) {
      setChoice(MIGRATION_SOURCE.FILES);
      setDirect(true);
      setHandOver(false);
      posthog?.capture(AnalyticsEvent.migration_source_chosen, {
        source: 'DROP',
      });
      onStepChange(choosesTarget ? 'target' : 'upload');
    }
  };

  const removePick = (name: string) => {
    const rest = picks.filter((pick) => pick.name !== name);
    setPicks(rest);
    const found = checkPicks(rest, assisted);
    setProblem(
      found && found.kind !== 'none' ? migrationFilesProblemLabel(found) : null,
    );
  };

  const dropProps = (fromStart: boolean) => ({
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: async (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      addPicks(await droppedFiles(event.dataTransfer.items), fromStart);
    },
  });

  // A folder picker makes no sense in the native apps' file sheet
  const folders = !isCapacitor();
  const pickers = (fromStart: boolean) => (
    <>
      <input
        ref={fileInput}
        id="migration-files"
        type="file"
        multiple
        className="sr-only"
        // iOS greys out the extensions it does not know (.zwo, .erg):
        // the apps accept any file and the check below sorts them
        accept={
          isCapacitor() || assisted || fromStart
            ? undefined
            : MIGRATION_FILE_EXTENSIONS.join(',')
        }
        onChange={(event) =>
          addPicks(looseFiles(Array.from(event.target.files ?? [])), fromStart)
        }
        data-migration-files
      />
      {folders && (
        <input
          ref={folderInput}
          type="file"
          className="sr-only"
          // Not in React's types, read by every desktop browser
          {...{ webkitdirectory: '' }}
          onChange={(event) =>
            addPicks(
              folderFiles(Array.from(event.target.files ?? [])),
              fromStart,
            )
          }
          data-migration-folder
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 max-sm:w-full"
          disabled={sending}
          onClick={() => fileInput.current?.click()}
        >
          <FileUp className="size-4" />
          {m.migration_files_pick()}
        </Button>
        {folders && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 max-sm:w-full"
            disabled={sending}
            onClick={() => folderInput.current?.click()}
          >
            <FolderUp className="size-4" />
            {m.migration_folder_pick()}
          </Button>
        )}
      </div>
    </>
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!source || create.isPending) return;
    if (takesApiKey) {
      if (!apiKey.trim()) {
        setProblem(m.migration_api_key_required());
        return;
      }
    } else {
      const found = checkPicks(picks, assisted);
      if (found) {
        setProblem(migrationFilesProblemLabel(found));
        return;
      }
    }
    setProblem(null);
    let files = picks.map((pick) => pick.files[0].file);
    if (!takesApiKey && needsZip(picks)) {
      setZipping(true);
      try {
        files = [await zipPicks(picks)];
      } catch {
        setProblem(m.migration_zip_failed());
        return;
      } finally {
        setZipping(false);
      }
    }
    setProgress(0);
    try {
      const created = await create.mutateAsync({
        input: {
          source,
          files: takesApiKey ? [] : files,
          apiKey: takesApiKey ? apiKey.trim() : undefined,
          libraryOnly: chosen === 'library',
          athleteId: typeof chosen === 'number' ? chosen : undefined,
          assisted,
          note: assisted ? note : undefined,
        },
        onProgress: setProgress,
      });
      posthog?.capture(AnalyticsEvent.migration_uploaded, {
        source,
        files: picks.reduce((sum, pick) => sum + pick.files.length, 0),
        megabytes: Math.round(pickSize(picks) / 1024 / 1024),
        dropped: direct,
        target: typeof chosen === 'number' ? 'athlete' : chosen,
        assisted,
      });
      onUploaded(created.migrationImportId);
    } catch {
      toast.error(m.migration_upload_failed());
    } finally {
      setProgress(null);
    }
  };

  const stepCounter = choice !== null && (
    <p className="px-1 text-xs text-muted-foreground">
      {m.migration_step({ current: index + 1, total: steps.length })}
    </p>
  );

  // A coach stuck on their export can move with the team instead; "Other"
  // already goes to the team
  const helpLine = isCoach && withTeam && choice !== 'OTHER' && (
    <p className="px-1 text-sm text-pretty text-muted-foreground">
      {m.migration_wizard_help_prefix()}{' '}
      <MigrationHelpWithUs
        source={`migration_${step}`}
        label={m.migration_wizard_help_action()}
        className="text-foreground"
      />
    </p>
  );

  if (step === 'source' || choice === null) {
    return (
      <div className="space-y-6">
        <SettingsSection
          title={m.migration_drop_title()}
          description={m.migration_drop_help()}
        >
          <SettingsPanel
            padded
            className={`space-y-3 border-2 border-dashed transition-colors ${dragging ? 'border-primary bg-primary/5' : 'border-transparent'}`}
            {...dropProps(true)}
            data-migration-drop
          >
            {pickers(true)}
          </SettingsPanel>
        </SettingsSection>
        <SettingsSection title={m.migration_choose_title()}>
          <SettingsPanel>
            {MIGRATION_CHOICES.map((item) => (
              <button
                key={item}
                type="button"
                data-migration-source={item}
                onClick={() => choose(item)}
                className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-sm font-medium">
                    {choiceLabel(item)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {item === 'OTHER' && withTeam
                      ? m.migration_source_other_team_hint()
                      : CHOICE_HINTS[item]()}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </SettingsPanel>
        </SettingsSection>
      </div>
    );
  }

  if (step === 'guide') {
    return (
      <div className="space-y-3">
        {stepCounter}
        <SettingsSection
          title={
            choice === 'OTHER'
              ? withTeam
                ? m.migration_team_title()
                : m.migration_other_title()
              : m.migration_guide_title({ source: choiceLabel(choice) })
          }
        >
          <SettingsPanel padded>
            <MigrationGuide choice={choice} withTeam={withTeam} />
          </SettingsPanel>
        </SettingsSection>
        {helpLine}
        {steps.length > 2 && (
          <div className="flex justify-end">
            <Button className="min-h-11 max-sm:w-full" onClick={next}>
              {m.migration_next()}
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (step === 'target') {
    const nameOf = (athleteId: number) => {
      const athlete = athletes.find((item) => item.athleteId === athleteId);
      return `${athlete?.user?.firstName ?? ''} ${athlete?.user?.lastName ?? ''}`.trim();
    };
    return (
      <div className="space-y-3">
        {stepCounter}
        <SettingsSection
          title={m.migration_target_title()}
          description={m.migration_target_help()}
        >
          <SettingsPanel padded className="space-y-2">
            <Label htmlFor="migration-target">
              {m.migration_target_label()}
            </Label>
            <Select
              value={targetValue(chosen)}
              onValueChange={(value) => setTarget(parseTarget(value))}
            >
              <SelectTrigger
                id="migration-target"
                className="w-full"
                data-migration-target
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((item) => (
                  <SelectItem key={item} value={targetValue(item)}>
                    {item === 'me'
                      ? m.migration_target_me()
                      : item === 'library'
                        ? m.migration_target_library()
                        : m.migration_target_athlete({ name: nameOf(item) })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsPanel>
        </SettingsSection>
        <div className="flex justify-end">
          <Button className="min-h-11 max-sm:w-full" onClick={next}>
            {m.migration_next()}
          </Button>
        </div>
      </div>
    );
  }

  const totalBytes = pickSize(picks);
  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      {stepCounter}
      <SettingsSection
        title={
          choice === 'OTHER'
            ? m.migration_team_title()
            : m.migration_upload_title()
        }
      >
        <SettingsPanel padded className="space-y-4">
          {takesApiKey ? (
            <div className="space-y-2">
              <Label htmlFor="migration-api-key">
                {m.migration_api_key_label()}
              </Label>
              <Input
                id="migration-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                disabled={sending}
                onChange={(event) => setApiKey(event.target.value)}
                className="h-11"
              />
            </div>
          ) : (
            <div
              className={`-m-2 space-y-3 rounded-md border-2 border-dashed p-2 transition-colors ${dragging ? 'border-primary bg-primary/5' : 'border-transparent'}`}
              {...dropProps(false)}
            >
              {pickers(false)}
              {picks.length > 0 && (
                <>
                  <ul className="divide-y rounded-md bg-muted/40 text-sm">
                    {picks.map((pick) => (
                      <li
                        key={pick.name}
                        className="flex min-h-11 items-center gap-2 py-1 pr-1 pl-3"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {pick.folder
                            ? m.migration_folder_row({
                                name: pick.name,
                                count: pick.files.length,
                              })
                            : pick.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {m.migration_megabytes({
                            size: megabytes(pick.size),
                          })}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-11 shrink-0"
                          disabled={sending}
                          aria-label={m.migration_files_remove({
                            name: pick.name,
                          })}
                          onClick={() => removePick(pick.name)}
                        >
                          <X className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    {m.migration_files_selected({
                      count: picks.length,
                      size: megabytes(totalBytes),
                    })}
                  </p>
                </>
              )}
            </div>
          )}
          {withTeam && !takesApiKey && choice !== 'OTHER' && (
            <div className="flex items-start gap-3">
              <Checkbox
                id="migration-hand-over"
                checked={handOver}
                disabled={sending}
                onCheckedChange={(checked) => {
                  setHandOver(checked === true);
                  setProblem(null);
                }}
                className="mt-0.5"
                data-migration-hand-over
              />
              <div className="space-y-0.5">
                <Label htmlFor="migration-hand-over">
                  {m.migration_team_toggle()}
                </Label>
                <p className="text-sm text-pretty text-muted-foreground">
                  {m.migration_team_toggle_help()}
                </p>
              </div>
            </div>
          )}
          {assisted && (
            <div className="space-y-2">
              <Label htmlFor="migration-note">{m.migration_note_label()}</Label>
              <Textarea
                id="migration-note"
                value={note}
                maxLength={2000}
                disabled={sending}
                placeholder={m.migration_note_placeholder()}
                onChange={(event) => setNote(event.target.value)}
                data-migration-note
              />
            </div>
          )}
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          {zipping && (
            <p role="status" className="text-sm text-muted-foreground">
              {m.migration_zipping()}
            </p>
          )}
          {progress !== null && (
            <div className="space-y-1.5" role="status">
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                aria-hidden
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {m.migration_uploading({ percent: Math.round(progress * 100) })}
              </p>
            </div>
          )}
        </SettingsPanel>
      </SettingsSection>
      {helpLine}
      <div className="flex justify-end">
        <Button
          type="submit"
          className="min-h-11 max-sm:w-full"
          disabled={sending}
          data-migration-submit
        >
          {takesApiKey
            ? m.migration_api_key_submit()
            : assisted
              ? m.migration_team_submit()
              : m.migration_upload_submit()}
        </Button>
      </div>
    </form>
  );
}
