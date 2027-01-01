import { m } from '@/paraglide/messages';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { useId, useState } from 'react';

import { ROUTE_SPORTS, type RouteSport } from '@openathlete/shared';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

type Sport = RouteSport | null;

type Props = {
  title: string;
  /** What each route is called, and its sport as far as it is known */
  routes: { name: string; sport: Sport }[];
  onClose: () => void;
  /** One sport per route, in the same order */
  onSave: (sports: RouteSport[]) => void;
  isSaving?: boolean;
};

/** Asks for the sport of routes. Mounted while open: it starts from `routes` */
export function RouteSportsDialog({
  title,
  routes,
  onClose,
  onSave,
  isSaving,
}: Props) {
  const [sports, setSports] = useState(() => routes.map(({ sport }) => sport));
  const complete = sports.every((sport) => sport !== null);
  const [first] = sports;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{m.coach_routes_sport_hint()}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] min-w-0 space-y-4 overflow-y-auto p-1">
          {routes.length > 1 && (
            <SportField
              label={m.coach_routes_sport_all()}
              value={sports.every((sport) => sport === first) ? first : null}
              onChange={(sport) => setSports(routes.map(() => sport))}
            />
          )}
          {routes.map(({ name }, index) => (
            <SportField
              // Two files can have one name
              key={index}
              label={name}
              value={sports[index]}
              onChange={(sport) =>
                setSports(sports.map((old, i) => (i === index ? sport : old)))
              }
            />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {m.cancel()}
          </Button>
          <Button
            disabled={!complete}
            isLoading={isSaving}
            onClick={() => complete && onSave(sports)}
            data-save-sports
          >
            {m.save()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SportField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Sport;
  onChange: (sport: RouteSport) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id} className="block break-words leading-snug">
        {label}
      </Label>
      <Select
        value={value ?? ''}
        onValueChange={(next) => {
          const sport = ROUTE_SPORTS.find((option) => option === next);
          if (sport) onChange(sport);
        }}
      >
        <SelectTrigger id={id} className="min-h-11 w-full">
          <SelectValue placeholder={m.select_a_sport()} />
        </SelectTrigger>
        <SelectContent>
          {ROUTE_SPORTS.map((sport) => (
            <SelectItem key={sport} value={sport}>
              {sportTypeLabelMap[sport]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
