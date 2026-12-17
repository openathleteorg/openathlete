import {
  useGetAthleteSettingsQuery,
  useUpdateAthleteSettingsMutation,
} from '@/api/athlete';
import { useSearchWeatherPlacesQuery } from '@/api/weather';
import { LoadingScreen } from '@/components/loading-screen';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { m } from '@/paraglide/messages';
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from '@/views/dashboard/settings-view/settings-section';
import { MapPin, X } from 'lucide-react';
import { useState } from 'react';

/**
 * The place whose forecast the calendar shows under each day, and whether it
 * shows it at all. The athlete types a name, picks one of the places the
 * search finds: the coordinates come with it, the forecast never asks with
 * text.
 */
export function WeatherSettingsCard({ athleteId }: { athleteId: number }) {
  const { data: settings, isLoading } = useGetAthleteSettingsQuery(athleteId);
  const updateMutation = useUpdateAthleteSettingsMutation(athleteId);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const { data: places, isFetching } = useSearchWeatherPlacesQuery(
    searching ? query : '',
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
    setSearching(false);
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
                setSearching(event.target.value.trim().length >= 2);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') setSearching(true);
              }}
            />
            <Button
              variant="outline"
              onClick={() => setSearching(true)}
              disabled={query.trim().length < 2 || isFetching}
            >
              {m.weather_place_search()}
            </Button>
          </div>
          {searching && (places?.length ?? 0) > 0 && (
            <ul className="divide-y rounded-md border">
              {places!.map((suggestion) => (
                <li key={`${suggestion.label}-${suggestion.latitude}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => choose(suggestion)}
                  >
                    <MapPin className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{suggestion.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searching && !isFetching && (places?.length ?? 0) === 0 && (
            <p className="text-sm text-muted-foreground">
              {m.weather_place_no_result()}
            </p>
          )}
        </div>

        <SettingsRow
          title={<Label htmlFor="weather-enabled">{m.weather_show()}</Label>}
          description={m.weather_show_description()}
        >
          <Switch
            id="weather-enabled"
            checked={enabled}
            onCheckedChange={(checked) =>
              updateMutation.mutate({ weatherLocationEnabled: checked })
            }
            disabled={updateMutation.isPending || !place}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
