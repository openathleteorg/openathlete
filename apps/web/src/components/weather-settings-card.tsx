import {
  useGetAthleteSettingsQuery,
  useUpdateAthleteSettingsMutation,
} from '@/api/athlete';
import { MIN_PLACE_QUERY, useSearchWeatherPlacesQuery } from '@/api/weather';
import { LoadingScreen } from '@/components/loading-screen';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from '@/views/dashboard/settings-view/settings-section';
import { MapPin, X } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Typing settles before the next search leaves: one request, not one per key */
const SEARCH_DEBOUNCE_MS = 300;

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

/**
 * The place whose forecast the calendar shows under each day, and whether it
 * shows it at all. The athlete types a name, picks one of the places the
 * search finds: the coordinates come with it, the forecast never asks with
 * text. Typing is debounced, since the search sits behind a rate limit.
 */
export function WeatherSettingsCard({ athleteId }: { athleteId: number }) {
  const { data: settings, isLoading } = useGetAthleteSettingsQuery(athleteId);
  const updateMutation = useUpdateAthleteSettingsMutation(athleteId);
  const [query, setQuery] = useState('');
  // A name is searched once typing settles, or at once on Enter or the button
  const [asked, setAsked] = useState<string | null>(null);
  const settled = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const term = asked ?? settled;
  const searches = term.length >= MIN_PLACE_QUERY;
  const { data: places, isFetching } = useSearchWeatherPlacesQuery(
    searches ? term : '',
    getLocale(),
  );

  if (isLoading) return <LoadingScreen />;

  const place = settings?.weatherLocationName ?? null;
  const enabled = settings?.weatherLocationEnabled ?? true;

  const choose = (picked: {
    label: string;
    latitude: number;
    longitude: number;
  }) => {
    updateMutation.mutate({
      weatherLocationName: picked.label,
      weatherLocationLatitude: picked.latitude,
      weatherLocationLongitude: picked.longitude,
      weatherLocationEnabled: true,
    });
    setQuery('');
    setAsked(null);
  };

  const clear = () => {
    updateMutation.mutate({ weatherLocationName: null });
  };

  return (
    <SettingsSection
      title={m.weather_settings_title()}
      description={m.weather_settings_description()}
    >
      <SettingsPanel>
        <SettingsRow
          title={
            <Label htmlFor="weather-place">{m.weather_place_label()}</Label>
          }
          description={place ?? m.weather_place_none()}
          stacked
        >
          {place ? (
            <Button
              variant="outline"
              className="min-h-11"
              onClick={clear}
              disabled={updateMutation.isPending}
            >
              <X className="size-4" />
              {m.weather_place_clear()}
            </Button>
          ) : null}
        </SettingsRow>

        <div className="space-y-2 px-4 py-3">
          <div className="flex gap-2">
            <Input
              id="weather-place"
              value={query}
              placeholder={m.weather_place_search_placeholder()}
              onChange={(event) => {
                setQuery(event.target.value);
                setAsked(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') setAsked(query.trim());
              }}
            />
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => setAsked(query.trim())}
              disabled={query.trim().length < MIN_PLACE_QUERY || isFetching}
            >
              {m.weather_place_search()}
            </Button>
          </div>
          {/* Results arrive while the field is being read, not after an action */}
          <div aria-live="polite">
            {searches && (places?.length ?? 0) > 0 && (
              <ul className="divide-y rounded-md border">
                {places!.map((suggestion) => (
                  <li key={`${suggestion.label}-${suggestion.latitude}`}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                      onClick={() => choose(suggestion)}
                    >
                      <MapPin className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{suggestion.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {searches && !isFetching && (places?.length ?? 0) === 0 && (
              <p className="text-sm text-muted-foreground">
                {m.weather_place_no_result()}
              </p>
            )}
          </div>
        </div>

        <SettingsRow
          title={<Label htmlFor="weather-enabled">{m.weather_show()}</Label>}
          description={m.weather_show_description()}
        >
          {/* 44 px touch target: the switch itself is 24 px high */}
          <div className="flex min-h-11 min-w-11 items-center justify-end">
            <Switch
              id="weather-enabled"
              checked={enabled}
              onCheckedChange={(checked) =>
                updateMutation.mutate({ weatherLocationEnabled: checked })
              }
              disabled={updateMutation.isPending || !place}
            />
          </div>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
