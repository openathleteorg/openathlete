import {
  useWorldProgressQuery,
  useWorldRenameMutation,
} from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { type ReactNode, useId, useState } from 'react';

import { WORLD_NICKNAME_MAX, worldNameDtoSchema } from '@openathlete/shared';

import {
  type Light,
  type Quality,
  type WorldSettings,
  updateSettings,
  useSettings,
} from '../settings';
import { playChallenge, playShift } from '../sounds';
import { Chip, Segmented, Slider, Switch, WorldButton } from './kit';
import {
  BikeIcon,
  CloseIcon,
  EyeIcon,
  MinusIcon,
  PlusIcon,
  SoundIcon,
  SparkIcon,
  UserIcon,
} from './kit/icons';

/** A setting: what it is, what it changes, and its control */
function Row({
  title,
  detail,
  children,
}: {
  title: string;
  detail: ReactNode;
  children: (labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid items-center gap-x-7 gap-y-3 border-b border-[var(--w-line)] py-[18px] last:border-b-0 md:grid-cols-[1fr_minmax(0,330px)]">
      <div>
        <h3 id={id} className="text-base font-semibold">
          {title}
        </h3>
        <p className="mt-1 text-[13px] leading-normal text-[var(--w-mute)]">
          {detail}
        </p>
      </div>
      <div className="min-w-0">{children(id)}</div>
    </div>
  );
}

/**
 * The name the other riders read, on the road and the leaderboards: the
 * first name and the initial of the last unless the rider writes another
 */
function NameRow() {
  const { data } = useWorldProgressQuery();
  const rename = useWorldRenameMutation();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? data?.nickname ?? '';
  const typed = value.trim();
  const valid =
    typed === '' || worldNameDtoSchema.safeParse({ nickname: typed }).success;
  const changed = typed !== (data?.nickname ?? '');
  const save = () => {
    if (!valid || !changed) return;
    rename.mutate(typed === '' ? null : typed, {
      onSuccess: () => setDraft(null),
    });
  };
  return (
    <Row
      title={m.world_setting_name()}
      detail={
        rename.isError
          ? m.world_setting_name_failed()
          : m.world_setting_name_detail({ name: data?.name ?? '' })
      }
    >
      {(labelId) => (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input
            aria-labelledby={labelId}
            aria-invalid={!valid}
            value={value}
            maxLength={WORLD_NICKNAME_MAX}
            placeholder={m.world_setting_name_placeholder()}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
            className="min-w-0 flex-1 rounded-full border-2 border-transparent bg-[var(--w-surface-2)] px-4 py-2 text-sm font-semibold text-[var(--w-text)] outline-none placeholder:font-normal placeholder:text-[var(--w-mute)] focus:border-[var(--w-sky)] aria-[invalid=true]:border-[var(--w-coral)]"
          />
          <WorldButton
            type="submit"
            variant="secondary"
            size="sm"
            disabled={!valid || !changed || rename.isPending}
          >
            {m.world_setting_name_save()}
          </WorldButton>
        </form>
      )}
    </Row>
  );
}

const SECTIONS = [
  { value: 'ride', icon: <BikeIcon />, label: m.world_settings_ride },
  { value: 'display', icon: <EyeIcon />, label: m.world_settings_display },
  { value: 'graphics', icon: <SparkIcon />, label: m.world_settings_graphics },
  { value: 'avatar', icon: <UserIcon />, label: m.world_settings_avatar },
  { value: 'sounds', icon: <SoundIcon />, label: m.world_settings_sounds },
] as const;

const BIKE_STEP_KG = 0.5;

function RideSettings({
  settings,
  riderMassKg,
}: {
  settings: WorldSettings;
  riderMassKg: number | null;
}) {
  const difficulty = Math.round(settings.trainerDifficulty * 100);
  const bike = settings.bikeMassKg;
  const kg = (value: number) =>
    `${value.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
  return (
    <>
      <Row
        title={m.world_setting_difficulty()}
        detail={m.world_setting_difficulty_detail()}
      >
        {(labelId) => (
          <>
            <p
              className="w-display mb-1 text-right text-base font-semibold"
              aria-hidden
            >
              {difficulty} %
            </p>
            <Slider
              aria-labelledby={labelId}
              aria-valuetext={`${difficulty} %`}
              value={difficulty}
              min={0}
              max={100}
              step={5}
              onValueChange={(value) =>
                updateSettings({ trainerDifficulty: value / 100 })
              }
              ticks={[
                m.world_setting_difficulty_flat(),
                m.world_setting_difficulty_real(),
              ]}
            />
          </>
        )}
      </Row>
      <Row
        title={m.world_setting_weight()}
        detail={m.world_setting_weight_detail()}
      >
        {(labelId) => (
          <div className="flex flex-wrap items-center gap-2.5">
            <Chip className="px-3.5 py-2 text-sm">
              {riderMassKg !== null
                ? m.world_setting_weight_profile({ weight: kg(riderMassKg) })
                : m.world_setting_weight_unknown()}
            </Chip>
            <div
              className="flex items-center gap-1 rounded-full bg-[var(--w-surface-2)] p-1"
              role="group"
              aria-labelledby={labelId}
            >
              <button
                type="button"
                className="w-mini size-8 rounded-full"
                aria-label={m.world_setting_bike_lighter()}
                disabled={bike <= 5}
                onClick={() =>
                  updateSettings({ bikeMassKg: bike - BIKE_STEP_KG })
                }
              >
                <MinusIcon />
              </button>
              <span
                className="min-w-[6.5em] text-center text-sm font-semibold tabular-nums"
                aria-live="polite"
              >
                {m.world_setting_bike({ weight: kg(bike) })}
              </span>
              <button
                type="button"
                className="w-mini size-8 rounded-full"
                aria-label={m.world_setting_bike_heavier()}
                disabled={bike >= 20}
                onClick={() =>
                  updateSettings({ bikeMassKg: bike + BIKE_STEP_KG })
                }
              >
                <PlusIcon />
              </button>
            </div>
          </div>
        )}
      </Row>
    </>
  );
}

/**
 * The settings, over the world (the ride pauses first). Each says what it
 * changes concretely; they stay on this device.
 */
export function SettingsPanel({
  open,
  onOpenChange,
  container,
  riderMassKg,
  onEditRider,
}: {
  /** Opens the rider editor, in the settings' place */
  onEditRider: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The World root: the panel takes its colours */
  container: HTMLElement | null;
  riderMassKg: number | null;
}) {
  const settings = useSettings();
  const quality = settings.quality ?? 'standard';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)] motion-safe:animate-in motion-safe:fade-in-0" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[min(88dvh,560px)] w-full max-w-[920px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-[0.98]"
          aria-describedby={undefined}
        >
          <header className="flex items-center gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <Dialog.Title className="w-display text-xl font-bold">
              {m.world_settings()}
            </Dialog.Title>
            <Dialog.Close asChild>
              <WorldButton
                variant="secondary"
                size="sm"
                icon
                className="ml-auto"
                aria-label={m.world_close()}
              >
                <CloseIcon />
              </WorldButton>
            </Dialog.Close>
          </header>
          <Tabs.Root
            defaultValue="ride"
            orientation="vertical"
            className="flex min-h-0 flex-1 flex-col md:flex-row"
          >
            <Tabs.List className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--w-line)] bg-[var(--w-night)] p-3 md:w-[220px] md:flex-col md:border-r md:border-b-0 md:p-[18px]">
              {SECTIONS.map((section) => (
                <Tabs.Trigger
                  key={section.value}
                  value={section.value}
                  className="flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[15px] font-semibold whitespace-nowrap max-md:flex-1 max-md:flex-col max-md:gap-1 max-md:px-1 max-md:py-2 max-md:text-[12px] text-[var(--w-mute)] transition-colors hover:text-[var(--w-text)] data-[state=active]:bg-[var(--w-surface)] data-[state=active]:text-white [&_svg]:size-[18px]"
                >
                  {section.icon}
                  {section.label()}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <div className="min-h-0 flex-1 overflow-y-auto px-[clamp(18px,3vw,30px)] py-2">
              <Tabs.Content value="ride">
                <Row
                  title={m.world_setting_others()}
                  detail={m.world_setting_others_detail()}
                >
                  {(labelId) => (
                    <Switch
                      aria-labelledby={labelId}
                      checked={settings.rideWithOthers}
                      onCheckedChange={(rideWithOthers) =>
                        updateSettings({ rideWithOthers })
                      }
                    />
                  )}
                </Row>
                <RideSettings settings={settings} riderMassKg={riderMassKg} />
              </Tabs.Content>
              <Tabs.Content value="display">
                <Row
                  title={m.world_setting_minimal()}
                  detail={m.world_setting_minimal_detail()}
                >
                  {(labelId) => (
                    <Switch
                      aria-labelledby={labelId}
                      checked={settings.minimalHud}
                      onCheckedChange={(minimalHud) =>
                        updateSettings({ minimalHud })
                      }
                    />
                  )}
                </Row>
              </Tabs.Content>
              <Tabs.Content value="graphics">
                <Row
                  title={m.world_setting_light()}
                  detail={m.world_setting_light_detail()}
                >
                  {(labelId) => (
                    <Segmented<Light>
                      aria-labelledby={labelId}
                      value={settings.light}
                      onValueChange={(light) => updateSettings({ light })}
                      options={[
                        { value: 'morning', label: m.world_light_morning() },
                        {
                          value: 'afternoon',
                          label: m.world_light_afternoon(),
                        },
                        { value: 'evening', label: m.world_light_evening() },
                      ]}
                    />
                  )}
                </Row>
                <Row
                  title={m.world_setting_quality()}
                  detail={m.world_setting_quality_detail()}
                >
                  {(labelId) => (
                    <Segmented<Quality>
                      aria-labelledby={labelId}
                      value={quality}
                      onValueChange={(value) =>
                        updateSettings({ quality: value, qualityChosen: true })
                      }
                      options={[
                        { value: 'flat', label: m.world_quality_flat() },
                        { value: 'eco', label: m.world_quality_eco() },
                        {
                          value: 'standard',
                          label: m.world_quality_standard(),
                        },
                        { value: 'high', label: m.world_quality_high() },
                      ]}
                    />
                  )}
                </Row>
              </Tabs.Content>
              <Tabs.Content value="avatar">
                <NameRow />
                <Row title={m.world_rider()} detail={m.world_rider_detail()}>
                  {(labelId) => (
                    <WorldButton
                      variant="secondary"
                      aria-describedby={labelId}
                      onClick={onEditRider}
                    >
                      {m.world_rider_open()}
                    </WorldButton>
                  )}
                </Row>
              </Tabs.Content>
              <Tabs.Content value="sounds">
                <Row
                  title={m.world_setting_sounds()}
                  detail={m.world_setting_sounds_detail()}
                >
                  {(labelId) => (
                    <Switch
                      aria-labelledby={labelId}
                      checked={settings.sounds}
                      onCheckedChange={(sounds) => {
                        updateSettings({ sounds });
                        // Heard at once: the level it will be
                        if (sounds) playChallenge();
                      }}
                    />
                  )}
                </Row>
                {settings.sounds && (
                  <Row
                    title={m.world_setting_volume()}
                    detail={m.world_setting_volume_detail()}
                  >
                    {(labelId) => (
                      <>
                        <p
                          className="w-display mb-1 text-right text-base font-semibold"
                          aria-hidden
                        >
                          {Math.round(settings.volume * 100)} %
                        </p>
                        <Slider
                          aria-labelledby={labelId}
                          aria-valuetext={`${Math.round(settings.volume * 100)} %`}
                          value={Math.round(settings.volume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          onValueChange={(value) =>
                            updateSettings({ volume: value / 100 })
                          }
                          // A click at the new level, to hear it
                          onPointerUp={() => playShift(true)}
                          onKeyUp={() => playShift(true)}
                        />
                      </>
                    )}
                  </Row>
                )}
              </Tabs.Content>
            </div>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
