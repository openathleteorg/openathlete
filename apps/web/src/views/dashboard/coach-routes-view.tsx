import {
  useCreateCoachRouteFromRunMutation,
  useDeleteCoachRouteMutation,
  useUpdateCoachRouteMutation,
} from '@/api/coach-route';
import { NameDialog } from '@/components/clubs/name-dialog';
import { CoachRouteList } from '@/components/coach-routes/coach-route-list';
import { RoutePreview } from '@/components/coach-routes/route-preview';
import { RouteSportsDialog } from '@/components/coach-routes/route-sports-dialog';
import { RunList } from '@/components/coach-routes/run-list';
import { coachRouteError } from '@/components/coach-routes/upload-error';
import { UploadRoutesButton } from '@/components/coach-routes/upload-routes-button';
import { ConfirmAction } from '@/components/confirm-action/confirm-action';
import {
  EarlyAccessChip,
  FeatureGate,
} from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageTitle } from '@/components/ui/page-title';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import {
  Bike,
  Lock,
  MapPinned,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  COACH_ROUTE_NAME_MAX_LENGTH,
  type CoachRouteDto,
  Feature,
  type RouteCandidateDto,
} from '@openathlete/shared';

/** The routes someone keeps to plan with, coach or not: theirs only */
export function CoachRoutesView() {
  const update = useUpdateCoachRouteMutation();
  const remove = useDeleteCoachRouteMutation();
  const [viewing, setViewing] = useState<CoachRouteDto | null>(null);
  const [renaming, setRenaming] = useState<CoachRouteDto | null>(null);
  const [sorting, setSorting] = useState<CoachRouteDto | null>(null);
  const [deleting, setDeleting] = useState<CoachRouteDto | null>(null);
  const [fromRun, setFromRun] = useState(false);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-8">
      <PageTitle desktopOnly>{m.coach_routes()}</PageTitle>
      <EarlyAccessChip feature={Feature.TRAINING_ROUTES} />
      <p className="flex gap-2 text-sm text-muted-foreground">
        <Lock className="mt-0.5 size-4 shrink-0" />
        {m.coach_routes_private_hint()}
      </p>
      <FeatureGate feature={Feature.TRAINING_ROUTES} place="routes-page">
        <UploadRoutesButton>
          <Button variant="outline" onClick={() => setFromRun(true)}>
            <MapPinned />
            {m.coach_routes_from_run()}
          </Button>
        </UploadRoutesButton>
      </FeatureGate>

      <CoachRouteList
        onSelect={setViewing}
        actions={(route) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0 md:size-9"
                aria-label={`${m.ui_more()}: ${route.name}`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setRenaming(route)}>
                <Pencil className="size-4" />
                {m.rename()}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSorting(route)}>
                <Bike className="size-4" />
                {m.coach_routes_set_sport()}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setDeleting(route)}
              >
                <Trash2 className="size-4" />
                {m.delete_()}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />

      <Dialog
        open={viewing !== null}
        onOpenChange={(next) => !next && setViewing(null)}
      >
        <DialogContent mobileFullscreen className="sm:max-w-xl">
          {viewing && (
            <RoutePreview route={viewing}>
              <Button variant="outline" onClick={() => setViewing(null)}>
                {m.ui_close()}
              </Button>
            </RoutePreview>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={fromRun} onOpenChange={setFromRun}>
        <DialogContent mobileFullscreen className="sm:max-w-xl">
          <OwnRunPicker onClose={() => setFromRun(false)} />
        </DialogContent>
      </Dialog>
      <NameDialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        onSubmit={(name) =>
          renaming &&
          update.mutate(
            { id: renaming.coachRouteId, body: { name } },
            {
              onSuccess: () => setRenaming(null),
              onError: () => toast.error(m.coach_routes_save_failed()),
            },
          )
        }
        title={m.rename()}
        label={m.name()}
        submitLabel={m.save()}
        maxLength={COACH_ROUTE_NAME_MAX_LENGTH}
        defaultValue={renaming?.name}
        isLoading={update.isPending}
      />
      {sorting && (
        <RouteSportsDialog
          title={m.coach_routes_set_sport()}
          routes={[sorting]}
          onClose={() => setSorting(null)}
          onSave={([sport]) =>
            update.mutate(
              { id: sorting.coachRouteId, body: { sport } },
              {
                onSuccess: () => setSorting(null),
                onError: () => toast.error(m.coach_routes_save_failed()),
              },
            )
          }
          isSaving={update.isPending}
        />
      )}
      <ConfirmAction
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.coachRouteId, {
            onSuccess: () => toast.success(m.training_route_removed()),
            onError: () => toast.error(m.coach_routes_save_failed()),
            onSettled: () => setDeleting(null),
          })
        }
        title={m.coach_routes_delete_title({ name: deleting?.name ?? '' })}
        message={m.coach_routes_delete_message()}
        confirmText={m.delete_()}
        isLoading={remove.isPending}
      />
    </div>
  );
}

/** Takes the route of one of the user's own activities */
function OwnRunPicker({ onClose }: { onClose: () => void }) {
  const [run, setRun] = useState<RouteCandidateDto | null>(null);
  const create = useCreateCoachRouteFromRunMutation();
  return (
    <>
      {run ? (
        <RoutePreview route={run}>
          <Button variant="outline" onClick={() => setRun(null)}>
            {m.onboarding_back()}
          </Button>
          <Button
            isLoading={create.isPending}
            onClick={() =>
              create.mutate(
                { activityEventId: run.eventId },
                {
                  onSuccess: () => {
                    toast.success(m.coach_routes_saved({ count: 1 }));
                    onClose();
                  },
                  onError: (error) => toast.error(coachRouteError(error)),
                },
              )
            }
            data-save-route
          >
            {m.save()}
          </Button>
        </RoutePreview>
      ) : (
        <DialogHeader>
          <DialogTitle>{m.coach_routes_from_run()}</DialogTitle>
          <DialogDescription>{m.training_route_hint()}</DialogDescription>
        </DialogHeader>
      )}
      <div className={cn('min-w-0 space-y-4', run && 'hidden')}>
        <RunList onSelect={setRun} />
      </div>
    </>
  );
}
