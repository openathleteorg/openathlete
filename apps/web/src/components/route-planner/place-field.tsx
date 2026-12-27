import { useSearchPlacesMutation } from '@/api/route-plan';
import { m } from '@/paraglide/messages';
import { Search } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import type { PlaceDto } from '@openathlete/shared';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { planError } from './plan-error';
import type { PlannerPoint } from './planner-state';

type Props = {
  point: PlannerPoint;
  label: string;
  /** Already numbered beside it: the label is for screen readers */
  hideLabel?: boolean;
  /** Points out that a place is still missing */
  invalid: boolean;
  onType: (label: string) => void;
  onPlace: (place: PlaceDto) => void;
  /** What else can be done with the point, beside it */
  children?: ReactNode;
};

/**
 * One point of the route by address. Searching costs a request, so it waits
 * for Enter or the button, and the user picks among the places found.
 */
export function PlaceField({
  point,
  label,
  hideLabel,
  invalid,
  onType,
  onPlace,
  children,
}: Props) {
  const id = useId();
  const search = useSearchPlacesMutation();
  const [places, setPlaces] = useState<PlaceDto[] | null>(null);
  const text = point.label.trim();

  const find = () => {
    // Placed already: asking again would only cost a request
    if (text.length < 2 || point.at || search.isPending) return;
    setPlaces(null);
    search.mutate(text, { onSuccess: setPlaces });
  };
  const found = point.at ? null : places;

  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <Label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </Label>
      <div className="flex gap-1">
        <Input
          id={id}
          value={point.label}
          maxLength={200}
          autoComplete="off"
          placeholder={m.route_plan_place_placeholder()}
          aria-invalid={invalid && !point.at}
          onChange={(event) => {
            setPlaces(null);
            search.reset();
            onType(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Enter looks for the place first, it does not plan yet
            event.preventDefault();
            find();
          }}
        />
        {!point.at && (
          <Button
            variant="outline"
            size="icon"
            type="button"
            aria-label={`${m.route_plan_find_place()}: ${label}`}
            title={m.route_plan_find_place()}
            disabled={text.length < 2}
            isLoading={search.isPending}
            onClick={find}
          >
            <Search />
          </Button>
        )}
        {children}
      </div>
      {search.isError && !point.at && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {planError(search.error)}
        </p>
      )}
      {found?.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {m.route_plan_no_place()}
        </p>
      )}
      {found && found.length > 0 && (
        <ul
          aria-label={m.route_plan_find_place()}
          className="divide-y overflow-hidden rounded-md border"
        >
          {found.map((place, i) => (
            <li key={i}>
              <button
                type="button"
                className="min-h-10 w-full px-3 py-2 text-left text-sm break-words outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => {
                  setPlaces(null);
                  onPlace(place);
                }}
              >
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
