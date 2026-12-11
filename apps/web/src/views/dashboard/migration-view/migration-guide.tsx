import { useGetMeQuery } from '@/api/user';
import { ImportIcsPlanDialog } from '@/components/import-ics-plan-dialog/import-ics-plan-dialog';
import { useUserRoles } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { type MigrationChoice } from '@/utils/migration';

import {
  MAX_MIGRATION_UPLOAD_BYTES,
  MIGRATION_SOURCE,
} from '@openathlete/shared';

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm marker:text-muted-foreground">
      {steps.map((step) => (
        <li key={step} className="pl-1 text-pretty">
          {step}
        </li>
      ))}
    </ol>
  );
}

function Note({ children }: { children: string }) {
  return (
    <p className="text-sm text-pretty text-muted-foreground">{children}</p>
  );
}

/** The exact steps to get the export out of the platform the user leaves */
export function MigrationGuide({
  choice,
  withTeam,
}: {
  choice: MigrationChoice;
  /** The instance's team takes any export: "other" sends it to them */
  withTeam: boolean;
}) {
  const roles = useUserRoles();
  const { data: me } = useGetMeQuery();
  switch (choice) {
    case MIGRATION_SOURCE.TRAININGPEAKS:
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          <Steps
            steps={[
              m.migration_tp_step_settings(),
              m.migration_tp_step_csv(),
              m.migration_tp_step_files(),
              m.migration_tp_step_library(),
            ]}
          />
          <Note>{m.migration_tp_premium()}</Note>
          <Note>{m.migration_tp_activities()}</Note>
        </div>
      );
    case MIGRATION_SOURCE.INTERVALS_ICU:
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          <Steps
            steps={[
              m.migration_intervals_step_settings(),
              m.migration_intervals_step_key(),
              m.migration_intervals_step_paste(),
            ]}
          />
          <Note>{m.migration_activities_note()}</Note>
        </div>
      );
    case MIGRATION_SOURCE.STRAVA:
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          <Steps
            steps={[
              m.migration_strava_step_settings(),
              m.migration_strava_step_request(),
              m.migration_strava_step_send(),
            ]}
          />
          <Note>{m.migration_strava_content()}</Note>
          <Note>
            {m.migration_strava_too_large({
              max: Math.round(MAX_MIGRATION_UPLOAD_BYTES / 1024 / 1024),
            })}
          </Note>
        </div>
      );
    case MIGRATION_SOURCE.GARMIN:
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          <Steps
            steps={[
              m.migration_garmin_step_account(),
              m.migration_garmin_step_request(),
              m.migration_garmin_step_send(),
            ]}
          />
          <Note>{m.migration_garmin_content()}</Note>
          <Note>{m.migration_garmin_rest()}</Note>
        </div>
      );
    case MIGRATION_SOURCE.FILES:
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          <Steps
            steps={[
              m.migration_files_step_gather(),
              m.migration_files_step_zip(),
              m.migration_files_step_loose(),
            ]}
          />
          {/* Their files are read like any other: only the export differs */}
          {me?.coachCurrentTool === 'NOLIO' && (
            <Note>{m.migration_files_nolio()}</Note>
          )}
          {me?.coachCurrentTool === 'FINAL_SURGE' && (
            <Note>{m.migration_files_final_surge()}</Note>
          )}
          <Note>{m.migration_activities_known()}</Note>
        </div>
      );
    case 'OTHER':
      return (
        <div className="space-y-4" data-migration-guide={choice}>
          {withTeam && <Note>{m.migration_team_body()}</Note>}
          <Note>{m.migration_other_body()}</Note>
          {/* The calendar import fills the user's own calendar */}
          {roles?.includes('ATHLETE') && <ImportIcsPlanDialog />}
        </div>
      );
  }
}
