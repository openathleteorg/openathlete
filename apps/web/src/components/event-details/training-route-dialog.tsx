import type { RunOwner } from '@/api/training-route';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { cn } from '@/utils/shadcn';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import type { SPORT_TYPE } from '@openathlete/shared';

import { CoachRouteList } from '../coach-routes/coach-route-list';
import type { PickedRoute } from '../coach-routes/picked-route';
import { RoutePreview } from '../coach-routes/route-preview';
import { RunList } from '../coach-routes/run-list';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

type Props = {
  /** Whose earlier activities */
  owner: RunOwner;
  /** The session's: routes of its group are shown first */
  sport: SPORT_TYPE;
  open: boolean;
  onClose: () => void;
  onUse: (route: PickedRoute) => void;
  isSaving?: boolean;
  /** To the page of the kept routes: it leaves the page this is on */
  manageLink?: boolean;
};

/** Earlier activities with GPS, and the user's own routes: look at one, take it */
export function TrainingRouteDialog({ open, onClose, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent mobileFullscreen className="sm:max-w-xl">
        {/* Mounted with the dialog: it opens on a fresh list */}
        <RoutePicker {...props} />
      </DialogContent>
    </Dialog>
  );
}

function RoutePicker({
  owner,
  sport,
  onUse,
  isSaving,
  manageLink,
}: Omit<Props, 'open' | 'onClose'>) {
  const [selected, setSelected] = useState<PickedRoute | null>(null);

  return (
    <>
      {selected ? (
        <RoutePreview route={selected}>
          <Button variant="outline" onClick={() => setSelected(null)}>
            {m.onboarding_back()}
          </Button>
          <Button
            isLoading={isSaving}
            onClick={() => onUse(selected)}
            data-use-route
          >
            {m.training_route_use()}
          </Button>
        </RoutePreview>
      ) : (
        <DialogHeader>
          <DialogTitle>{m.training_route_choose_any()}</DialogTitle>
          <DialogDescription>{m.training_route_hint_any()}</DialogDescription>
        </DialogHeader>
      )}
      {/* Kept while one is looked at, for its filters and place in the list */}
      <div className={cn('min-w-0 space-y-4', selected && 'hidden')}>
        <Tabs defaultValue="runs" className="gap-4">
          <TabsList className="w-full">
            <TabsTrigger value="runs">{m.training_route_runs()}</TabsTrigger>
            <TabsTrigger value="routes">{m.coach_routes()}</TabsTrigger>
          </TabsList>
          <TabsContent value="runs" className="space-y-4">
            <RunList owner={owner} sport={sport} onSelect={setSelected} />
          </TabsContent>
          <TabsContent value="routes" className="space-y-3">
            <CoachRouteList sport={sport} onSelect={setSelected} />
            {manageLink && (
              <Button variant="link" className="px-0 max-md:h-11" asChild>
                <Link to={getPath(['dashboard', 'routes'])}>
                  {m.coach_routes_manage()}
                </Link>
              </Button>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
