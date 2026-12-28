import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { m } from '@/paraglide/messages';
import { Check, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';

import { PickedAthlete } from './use-coached-athletes';
import { useGroupFilterOptions } from './use-group-filter';

type Props = {
  athletes: PickedAthlete[];
  /** Athlete ids */
  selected: Set<number>;
  onChange: (selected: Set<number>) => void;
};

/**
 * Picks athletes the coach coaches: a whole group at once (their own
 * groups, their clubs'), then one by one, with a search for long lists.
 */
export function AthletePicker({ athletes, selected, onChange }: Props) {
  const groups = useGroupFilterOptions();
  // One row per club: its name once, then its groups by their own names
  const sources = useMemo(() => {
    const bySource = new Map<string | null, typeof groups>();
    for (const group of groups) {
      bySource.set(group.club, [...(bySource.get(group.club) ?? []), group]);
    }
    return [...bySource.entries()];
  }, [groups]);
  const [search, setSearch] = useState('');
  const eligible = useMemo(
    () => new Set(athletes.map((athlete) => athlete.athleteId)),
    [athletes],
  );
  const shown = search.trim()
    ? athletes.filter((athlete) =>
        athlete.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
      )
    : athletes;

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  const membersOf = (ids: Set<number>) =>
    [...ids].filter((id) => eligible.has(id));
  // A group already picked in full comes out again
  const toggleGroup = (ids: number[], picked: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (picked) next.delete(id);
      else next.add(id);
    }
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-4">
      {groups.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{m.plan_for_athletes_groups()}</p>
          {sources.map(([club, clubGroups]) => (
            <div key={club ?? ''} className="space-y-1.5">
              {club && sources.length > 1 && (
                <p className="text-xs text-muted-foreground">{club}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {clubGroups.map((group) => {
                  const ids = membersOf(group.athleteIds);
                  const picked =
                    ids.length > 0 && ids.every((id) => selected.has(id));
                  return (
                    <Button
                      key={group.value}
                      // Some dialogs show the picker inside their form
                      type="button"
                      variant={picked ? 'default' : 'outline'}
                      size="sm"
                      className="rounded-full max-md:h-11"
                      aria-pressed={picked}
                      // The club stays in the name screen readers announce
                      aria-label={`+ ${group.label}`}
                      title={group.label}
                      onClick={() => toggleGroup(ids, picked)}
                    >
                      {picked ? <Check /> : <Plus />}
                      {group.name}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">
            {m.plan_for_athletes_athletes({ count: selected.size })}
          </p>
          {selected.size > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-md:h-11"
              onClick={() => onChange(new Set())}
            >
              {m.plan_for_athletes_clear()}
            </Button>
          )}
        </div>
        {athletes.length > 8 && (
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={m.club_search_people()}
            aria-label={m.club_search_people()}
          />
        )}
        {athletes.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {m.plan_for_athletes_no_athletes()}
          </p>
        ) : (
          // shrink-0: in a phone's sheet the list would shrink to nothing,
          // the sheet scrolls instead
          <ul className="max-h-80 shrink-0 divide-y overflow-y-auto rounded-xl border">
            {shown.map((athlete) => (
              <li key={athlete.athleteId}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 text-sm transition-colors active:bg-accent md:min-h-11">
                  <PersonAvatar
                    name={athlete.name}
                    seed={athlete.userId}
                    className="size-9"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {athlete.name}
                  </span>
                  <Checkbox
                    checked={selected.has(athlete.athleteId)}
                    onCheckedChange={() => toggle(athlete.athleteId)}
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
