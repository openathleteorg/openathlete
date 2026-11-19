import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import * as Dialog from '@radix-ui/react-dialog';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import {
  BEARDS,
  BIKE_COLOURS,
  FACES,
  HAIRS,
  HAIR_COLOURS,
  HELMET_COLOURS,
  JERSEY_COLOURS,
  JERSEY_DESIGNS,
  type RiderLook,
  SKINS,
  randomLook,
} from '../rider/look';
import type { RiderPreview } from '../rider/preview';
import { updateSettings, useSettings } from '../settings';
import { Segmented, WorldButton } from './kit';
import { CloseIcon } from './kit/icons';
import { useRadioKeys } from './kit/radio-keys';

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

/** A choice among colours: round swatches, a ring round the chosen one */
function Swatches<T extends number>({
  labelId,
  values,
  value,
  onChange,
}: {
  labelId: string;
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { onKeyDown, item } = useRadioKeys(values, value, onChange);
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="flex flex-wrap gap-2.5"
      onKeyDown={onKeyDown}
    >
      {values.map((colour, index) => (
        <button
          key={colour}
          type="button"
          {...item(index)}
          aria-label={m.world_rider_colour_option({ number: index + 1 })}
          className={cn(
            'size-[34px] rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)] transition-shadow',
            value === colour &&
              'shadow-[0_0_0_3px_var(--w-ink),0_0_0_5px_#fff]',
          )}
          style={{ background: hex(colour) }}
          onClick={() => onChange(colour)}
        />
      ))}
    </div>
  );
}

/** A choice with its name above it */
function Pick({
  title,
  children,
}: {
  title: string;
  children: (labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3 border-b border-[var(--w-line)] py-4 last:border-b-0">
      <h3 id={id} className="text-[15px] font-semibold">
        {title}
      </h3>
      {children(id)}
    </div>
  );
}

type Tab = 'head' | 'kit' | 'bike';

/**
 * The rider editor, over the world: the rider on their bike turning in a
 * studio, a few choices beside it in three tabs, and the dice. Changes are
 * seen at once on the rider here, and kept for the world when done
 */
export function RiderEditor({
  open,
  onOpenChange,
  container,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  container: HTMLElement | null;
}) {
  const settings = useSettings();
  const [look, setLook] = useState<RiderLook>(settings.look);
  const [tab, setTab] = useState<Tab>('head');
  const [busy, setBusy] = useState(true);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const preview = useRef<RiderPreview | null>(null);
  const shown = useRef<RiderLook | null>(null);

  // Each opening starts from the look the world has
  useEffect(() => {
    if (open) setLook(settings.look);
  }, [open, settings.look]);

  // The stage, while the editor is open. Loaded on first use: the rider's
  // builders are heavy
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    setBusy(true);
    // Let the dialog paint before the first, longest build
    const timer = window.setTimeout(async () => {
      const [{ RiderPreview }, { prepareDetail }] = await Promise.all([
        import('../rider/preview'),
        import('../rider/detail'),
      ]);
      await prepareDetail();
      const element = canvas.current;
      if (cancelled || !element) return;
      const stage = new RiderPreview(element, look);
      shown.current = look;
      preview.current = stage;
      const resize = () =>
        stage.setSize(element.clientWidth, element.clientHeight);
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(element);
      setBusy(false);
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      observer?.disconnect();
      preview.current?.dispose();
      preview.current = null;
    };
    // The stage is made once per opening; later looks are applied below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A new look: shown once the "preparing" veil has painted
  useEffect(() => {
    const stage = preview.current;
    if (!stage || shown.current === look) return;
    setBusy(true);
    const timer = window.setTimeout(() => {
      stage.setLook(look);
      shown.current = look;
      setBusy(false);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [look]);

  const change = (part: Partial<RiderLook>) =>
    setLook((current) => ({ ...current, ...part }));
  const close = (keep: boolean) => {
    if (keep) updateSettings({ look });
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close(true)}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)] motion-safe:animate-in motion-safe:fade-in-0" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[min(94dvh,640px)] w-full max-w-[1040px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-[0.98]"
          aria-describedby={undefined}
        >
          <header className="flex items-center gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <Dialog.Title className="w-display text-xl font-bold">
              {m.world_rider()}
            </Dialog.Title>
            <WorldButton
              variant="secondary"
              size="sm"
              className="ml-auto"
              onClick={() => setLook(randomLook())}
            >
              {m.world_rider_random()}
            </WorldButton>
            <WorldButton
              variant="secondary"
              size="sm"
              icon
              aria-label={m.world_close()}
              onClick={() => close(true)}
            >
              <CloseIcon />
            </WorldButton>
          </header>
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <div className="relative h-[38%] shrink-0 bg-[radial-gradient(circle_at_50%_40%,var(--w-surface),var(--w-night))] md:h-auto md:flex-1">
              <canvas
                ref={canvas}
                className="absolute inset-0 size-full cursor-grab active:cursor-grabbing"
                aria-hidden
              />
              <p
                className={cn(
                  'pointer-events-none absolute inset-x-0 bottom-4 text-center text-[13px] text-[var(--w-mute)] transition-opacity',
                  busy ? 'opacity-100' : 'opacity-0',
                )}
                aria-live="polite"
              >
                {busy ? m.world_rider_building() : ''}
              </p>
            </div>
            <div className="flex min-h-0 flex-col md:w-[380px] md:border-l md:border-[var(--w-line)]">
              <div className="px-6 pt-4">
                <Segmented<Tab>
                  aria-label={m.world_rider()}
                  value={tab}
                  onValueChange={setTab}
                  options={[
                    { value: 'head', label: m.world_rider_tab_head() },
                    { value: 'kit', label: m.world_rider_tab_kit() },
                    { value: 'bike', label: m.world_rider_tab_bike() },
                  ]}
                />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-2">
                {tab === 'head' && (
                  <>
                    <Pick title={m.world_rider_skin()}>
                      {(id) => (
                        <Swatches
                          labelId={id}
                          values={SKINS}
                          value={look.skin}
                          onChange={(skin) => change({ skin })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_face()}>
                      {(id) => (
                        <Segmented
                          aria-labelledby={id}
                          className="flex-wrap"
                          value={String(look.face)}
                          onValueChange={(face) =>
                            change({ face: Number(face) as RiderLook['face'] })
                          }
                          options={FACES.map((face) => ({
                            value: String(face),
                            label: String(face + 1),
                          }))}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_hair()}>
                      {(id) => (
                        <Segmented<RiderLook['hair']>
                          aria-labelledby={id}
                          className="flex-wrap"
                          value={look.hair}
                          onValueChange={(hair) => change({ hair })}
                          options={HAIRS.map((hair) => ({
                            value: hair,
                            label: HAIR_LABELS[hair](),
                          }))}
                        />
                      )}
                    </Pick>
                    {look.hair !== 'bald' && (
                      <Pick title={m.world_rider_hair_colour()}>
                        {(id) => (
                          <Swatches
                            labelId={id}
                            values={HAIR_COLOURS}
                            value={look.hairColour}
                            onChange={(hairColour) => change({ hairColour })}
                          />
                        )}
                      </Pick>
                    )}
                    <Pick title={m.world_rider_beard()}>
                      {(id) => (
                        <Segmented<RiderLook['beard']>
                          aria-labelledby={id}
                          value={look.beard}
                          onValueChange={(beard) => change({ beard })}
                          options={BEARDS.map((beard) => ({
                            value: beard,
                            label: BEARD_LABELS[beard](),
                          }))}
                        />
                      )}
                    </Pick>
                  </>
                )}
                {tab === 'kit' && (
                  <>
                    <Pick title={m.world_rider_jersey()}>
                      {(id) => (
                        <Swatches
                          labelId={id}
                          values={JERSEY_COLOURS}
                          value={look.jersey}
                          onChange={(jersey) => change({ jersey })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_design()}>
                      {(id) => (
                        <Segmented<RiderLook['design']>
                          aria-labelledby={id}
                          className="flex-wrap"
                          value={look.design}
                          onValueChange={(design) => change({ design })}
                          options={JERSEY_DESIGNS.map((design) => ({
                            value: design,
                            label: DESIGN_LABELS[design](),
                          }))}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_helmet()}>
                      {(id) => (
                        <Swatches
                          labelId={id}
                          values={HELMET_COLOURS}
                          value={look.helmet}
                          onChange={(helmet) => change({ helmet })}
                        />
                      )}
                    </Pick>
                  </>
                )}
                {tab === 'bike' && (
                  <Pick title={m.world_rider_frame()}>
                    {(id) => (
                      <Swatches
                        labelId={id}
                        values={BIKE_COLOURS}
                        value={look.bike}
                        onChange={(bike) => change({ bike })}
                      />
                    )}
                  </Pick>
                )}
              </div>
              <footer className="border-t border-[var(--w-line)] px-6 py-4">
                <WorldButton className="w-full" onClick={() => close(true)}>
                  {m.world_rider_done()}
                </WorldButton>
              </footer>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const HAIR_LABELS: Record<RiderLook['hair'], () => string> = {
  short: m.world_rider_hair_short,
  curly: m.world_rider_hair_curly,
  long: m.world_rider_hair_long,
  ponytail: m.world_rider_hair_ponytail,
  buzz: m.world_rider_hair_buzz,
  bald: m.world_rider_hair_bald,
};

const BEARD_LABELS: Record<RiderLook['beard'], () => string> = {
  none: m.world_rider_beard_none,
  stubble: m.world_rider_beard_stubble,
  beard: m.world_rider_beard_full,
};

const DESIGN_LABELS: Record<RiderLook['design'], () => string> = {
  plain: m.world_rider_design_plain,
  band: m.world_rider_design_band,
  stripes: m.world_rider_design_stripes,
  sash: m.world_rider_design_sash,
};
