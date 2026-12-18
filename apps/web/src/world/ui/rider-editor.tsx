import {
  useWorldProgressQuery,
  useWorldPurchaseMutation,
} from '@/api/world/world.hooks';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import * as Dialog from '@radix-ui/react-dialog';
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import {
  SPARKS_PER_MINUTE_AT_FTP,
  type WorldItem,
  type WorldItemKind,
  unlocked,
} from '@openathlete/shared';

import { WorldEvent, trackWorld } from '../analytics';
import { WorldLoader } from '../brand/world-loader';
import { LOOK_KEY, itemFor, keepOwned, owns, triedOn } from '../progress/shop';
import {
  BEARDS,
  BIKE_COLOURS,
  FACES,
  FRAMES,
  HAIRS,
  HAIR_COLOURS,
  HELMET_COLOURS,
  HELMET_STYLES,
  JERSEY_COLOURS,
  JERSEY_DESIGNS,
  type RiderLook,
  SKINS,
  WHEELS,
  randomLook,
} from '../rider/look';
import { lookReady } from '../rider/model-builder';
import type { RiderPreview } from '../rider/preview';
import { updateSettings, useSettings } from '../settings';
import { playPurchase } from '../sounds';
import { Segmented, WorldButton } from './kit';
import { CloseIcon } from './kit/icons';
import { useRadioKeys } from './kit/radio-keys';
import { Confetti } from './progress/celebrations';
import {
  DESIGN_LABELS,
  FRAME_LABELS,
  HELMET_STYLE_LABELS,
  WHEEL_LABELS,
  itemName,
} from './progress/item-labels';
import { ItemThumb } from './progress/item-thumb';
import { SparkIcon, Sparks } from './progress/spark';
import { useRolling } from './progress/use-rolling';

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

/** What the shop knows of the rider: what they have, what they can spend */
interface Shop {
  owned: ReadonlySet<string>;
  balance: number | null;
  level: number;
}

/**
 * A lock and the price, on what is not owned yet; gold for the dreams; the
 * level instead, on what the rider's level does not open yet
 */
function PriceTag({ item, shop }: { item: WorldItem; shop: Shop }) {
  const affordable = shop.balance !== null && shop.balance >= item.price;
  if (!unlocked(item, shop.level))
    return (
      <span className="inline-flex items-center gap-[3px] rounded-full bg-[rgb(255_209_102/0.16)] px-1.5 py-px text-[10.5px] leading-[15px] font-bold text-[var(--w-sun)] tabular-nums">
        <LockIcon />
        {m.world_level_short({ level: item.level! })}
      </span>
    );
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[3px] rounded-full px-1.5 py-px text-[10.5px] leading-[15px] font-bold tabular-nums',
        item.dream
          ? 'bg-[linear-gradient(90deg,#d4af37,#ffd166)] text-[#3b2a00]'
          : affordable
            ? 'bg-[rgb(76_255_169/0.16)] text-[var(--w-mint)]'
            : 'bg-[rgb(238_242_255/0.1)] text-[var(--w-mute)]',
      )}
    >
      <LockIcon />
      {item.price.toLocaleString()}
    </span>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 12 12" className="size-[9px]" aria-hidden>
      <path
        d="M3.5 5V3.8a2.5 2.5 0 0 1 5 0V5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="2" y="5" width="8" height="6" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** The label of a choice that may be for sale: its name, and its price */
const choiceLabel = (
  shop: Shop,
  kind: WorldItemKind,
  value: number | string,
) => {
  const item = itemFor(kind, value);
  if (!item || owns(shop.owned, item, shop.level)) return '';
  if (!unlocked(item, shop.level))
    return ` · ${m.world_level_label({ level: item.level! })}`;
  return ` · ${m.world_shop_locked({ price: item.price })}`;
};

/**
 * A choice among colours: round swatches, a ring round the chosen one.
 * Those not owned yet wear a lock and their price; they can still be
 * picked, to be tried on
 */
function Swatches<T extends number>({
  labelId,
  kind,
  shop,
  values,
  value,
  onChange,
}: {
  labelId: string;
  /** The shop's kind of item, when these are sold */
  kind?: WorldItemKind;
  shop: Shop;
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { onKeyDown, item } = useRadioKeys(values, value, onChange);
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="flex flex-wrap gap-x-2.5 gap-y-2"
      onKeyDown={onKeyDown}
    >
      {values.map((colour, index) => {
        const forSale = kind ? itemFor(kind, colour) : null;
        const locked =
          forSale && !owns(shop.owned, forSale, shop.level) ? forSale : null;
        return (
          <span
            key={colour}
            className="flex w-[38px] flex-col items-center gap-1"
          >
            <button
              type="button"
              {...item(index)}
              aria-label={
                m.world_rider_colour_option({ number: index + 1 }) +
                (kind ? choiceLabel(shop, kind, colour) : '')
              }
              className={cn(
                'relative size-[34px] rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)] transition-[box-shadow,transform] active:scale-95',
                value === colour &&
                  'shadow-[0_0_0_3px_var(--w-ink),0_0_0_5px_#fff]',
                locked?.dream &&
                  value !== colour &&
                  'shadow-[0_0_0_2px_var(--w-ink),0_0_0_3.5px_#d4af37]',
              )}
              style={{ background: hex(colour) }}
              onClick={() => onChange(colour)}
            />
            {locked && <PriceTag item={locked} shop={shop} />}
          </span>
        );
      })}
    </div>
  );
}

/**
 * A choice among styles: cards with their name, and the lock and price of
 * those for sale
 */
function Styles<T extends string>({
  labelId,
  kind,
  shop,
  values,
  labels,
  value,
  onChange,
}: {
  labelId: string;
  kind: WorldItemKind;
  shop: Shop;
  values: readonly T[];
  labels: Record<T, () => string>;
  value: T;
  onChange: (value: T) => void;
}) {
  const { onKeyDown, item } = useRadioKeys(values, value, onChange);
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
      onKeyDown={onKeyDown}
    >
      {values.map((style, index) => {
        const forSale = itemFor(kind, style);
        const locked =
          forSale && !owns(shop.owned, forSale, shop.level) ? forSale : null;
        const chosen = value === style;
        return (
          <button
            key={style}
            type="button"
            {...item(index)}
            aria-label={labels[style]() + choiceLabel(shop, kind, style)}
            className={cn(
              'flex min-h-[52px] flex-col items-start justify-center gap-1 rounded-[12px] px-3 py-2 text-left text-[13.5px] font-semibold transition-[background,box-shadow,transform] active:scale-[0.98]',
              chosen
                ? 'bg-[var(--w-sky)] text-[var(--w-night)]'
                : 'bg-[var(--w-surface)] hover:bg-[rgb(238_242_255/0.12)]',
              locked?.dream && !chosen && 'shadow-[inset_0_0_0_1.5px_#d4af37]',
            )}
            onClick={() => onChange(style)}
          >
            {labels[style]()}
            {locked && <PriceTag item={locked} shop={shop} />}
          </button>
        );
      })}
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

/**
 * What the rider is trying on and does not have yet, above the done
 * button: each item, its price, the button to buy it or how far off it is.
 * A purchase pops; closing takes off what was not bought
 */
function TryOn({
  items,
  shop,
  onKeep,
}: {
  items: WorldItem[];
  shop: Shop;
  onKeep: () => void;
}) {
  const purchase = useWorldPurchaseMutation();
  const [bought, setBought] = useState<string | null>(null);
  useEffect(() => {
    if (!bought) return;
    const timer = window.setTimeout(() => setBought(null), 1800);
    return () => window.clearTimeout(timer);
  }, [bought]);
  if (!items.length && !bought) return null;
  return (
    <div className="relative grid gap-2 border-t border-[var(--w-line)] px-6 pt-3 max-md:gap-1.5 max-md:pt-2">
      {bought && (
        <p
          className="w-display w-record-pop relative flex items-center gap-2 text-[15px] font-bold text-[var(--w-mint)]"
          role="status"
        >
          <Confetti count={18} />
          {m.world_shop_bought()}
        </p>
      )}
      {items.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="w-label text-[var(--w-mango)]">
              {m.world_shop_trying()}
            </span>
            <button
              type="button"
              className="text-[12.5px] font-semibold text-[var(--w-mute)] underline underline-offset-2 hover:text-white"
              onClick={onKeep}
            >
              {m.world_shop_keep()}
            </button>
          </div>
          <ul className="grid gap-1.5">
            {items.map((item) => {
              const short =
                shop.balance === null ? null : item.price - shop.balance;
              return (
                <li key={item.id} className="flex items-center gap-2.5">
                  <ItemThumb item={item} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">
                    {itemName(item)}
                  </span>
                  {!unlocked(item, shop.level) ? (
                    <span className="text-[12px] font-semibold text-[var(--w-sun)]">
                      {m.world_shop_level({ level: item.level! })}
                    </span>
                  ) : short !== null && short > 0 ? (
                    <span className="flex items-center gap-1 text-[12px] text-[var(--w-mute)] tabular-nums">
                      {m.world_shop_short({ sparks: short.toLocaleString() })}
                      <SparkIcon />
                    </span>
                  ) : (
                    <WorldButton
                      size="sm"
                      disabled={shop.balance === null || purchase.isPending}
                      onClick={() =>
                        purchase.mutate(item.id, {
                          onSuccess: () => {
                            trackWorld(WorldEvent.item_bought, {
                              item: item.id,
                              kind: item.kind,
                              price: item.price,
                              dream: !!item.dream,
                            });
                            setBought(item.id);
                            playPurchase();
                          },
                          onError: () => toast.error(m.world_shop_failed()),
                        })
                      }
                    >
                      {m.world_shop_buy()}
                      <Sparks amount={item.price} />
                    </WorldButton>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-[11.5px] text-[var(--w-mute)] max-md:hidden">
            {m.world_shop_unsaved()}
          </p>
        </>
      )}
    </div>
  );
}

/** The wallet in the editor's header, rolling as it is spent */
function Wallet({ balance }: { balance: number }) {
  const shown = useRolling(balance);
  return (
    <span
      className="w-display flex items-center gap-1.5 rounded-full bg-[var(--w-surface)] px-3 py-1 text-[15px] font-bold tabular-nums"
      title={m.world_sparks_explain({ rate: SPARKS_PER_MINUTE_AT_FTP })}
    >
      <SparkIcon className="w-spark-spin size-[1.1em]" />
      {shown.toLocaleString()}
      <span className="sr-only">{m.world_sparks()}</span>
    </span>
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
  const { data: progress } = useWorldProgressQuery();
  const shop = useMemo<Shop>(
    () => ({
      owned: new Set(progress?.owned ?? []),
      balance: progress?.sparks ?? null,
      level: progress?.level.level ?? 1,
    }),
    [progress],
  );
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
      // The rider and the bike are made off the page (see model-builder.ts)
      await Promise.all([prepareDetail(), lookReady(look, 'high')]);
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
      await stage.ready;
      if (!cancelled) setBusy(false);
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

  // A new look: its models made off the page, under the "preparing" veil,
  // then put on
  useEffect(() => {
    const stage = preview.current;
    if (!stage || shown.current === look) return;
    let cancelled = false;
    setBusy(true);
    void lookReady(look, 'high')
      .then(() => (cancelled ? undefined : stage.setLook(look)))
      .then(() => {
        if (cancelled) return;
        shown.current = look;
        setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [look]);

  const change = (part: Partial<RiderLook>) =>
    setLook((current) => ({ ...current, ...part }));
  // Only what is owned is kept: what is tried on goes back as it was
  const keep = (next: RiderLook) =>
    keepOwned(next, settings.look, shop.owned, shop.level);
  // What was worn before the shop stays worn, bought or not
  const trying = triedOn(look, shop.owned, shop.level).filter(
    (item) => look[LOOK_KEY[item.kind]] !== settings.look[LOOK_KEY[item.kind]],
  );
  const close = (save: boolean) => {
    if (save) updateSettings({ look: keep(look) });
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close(true)}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(5_12_52/0.6)] motion-safe:animate-in motion-safe:fade-in-0" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[94dvh] md:h-[min(94dvh,640px)] w-full max-w-[1040px] flex-col overflow-hidden rounded-t-[24px] bg-[var(--w-ink)] text-[var(--w-text)] outline-none md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:rounded-[24px] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-[0.98]"
          aria-describedby={undefined}
        >
          <header className="flex items-center gap-3 border-b border-[var(--w-line)] px-6 py-4">
            <Dialog.Title className="w-display text-xl font-bold">
              {m.world_rider()}
            </Dialog.Title>
            {shop.balance !== null && (
              <span className="ml-auto">
                <Wallet balance={shop.balance} />
              </span>
            )}
            <WorldButton
              variant="secondary"
              size="sm"
              className={cn(shop.balance === null && 'ml-auto')}
              onClick={() =>
                setLook(keepOwned(randomLook(), look, shop.owned, shop.level))
              }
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
            <div className="relative h-[30%] shrink-0 bg-[radial-gradient(circle_at_50%_40%,var(--w-surface),var(--w-night))] md:h-auto md:flex-1">
              <canvas
                ref={canvas}
                className="absolute inset-0 size-full cursor-grab active:cursor-grabbing"
                aria-hidden
              />
              <div
                className={cn(
                  'pointer-events-none absolute inset-x-0 bottom-3 grid justify-items-center gap-1 transition-opacity duration-300',
                  busy ? 'opacity-100' : 'opacity-0',
                )}
              >
                <WorldLoader small />
                <p
                  className="text-center text-[13px] text-[var(--w-mute)]"
                  aria-live="polite"
                >
                  {busy ? m.world_rider_building() : ''}
                </p>
              </div>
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
                          shop={shop}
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
                            shop={shop}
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
                          shop={shop}
                          kind="jersey"
                          values={JERSEY_COLOURS}
                          value={look.jersey}
                          onChange={(jersey) => change({ jersey })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_design()}>
                      {(id) => (
                        <Styles
                          labelId={id}
                          kind="design"
                          shop={shop}
                          values={JERSEY_DESIGNS}
                          labels={DESIGN_LABELS}
                          value={look.design}
                          onChange={(design) => change({ design })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_helmet()}>
                      {(id) => (
                        <Swatches
                          labelId={id}
                          shop={shop}
                          kind="helmet"
                          values={HELMET_COLOURS}
                          value={look.helmet}
                          onChange={(helmet) => change({ helmet })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_helmet_style()}>
                      {(id) => (
                        <Styles
                          labelId={id}
                          kind="helmetStyle"
                          shop={shop}
                          values={HELMET_STYLES}
                          labels={HELMET_STYLE_LABELS}
                          value={look.helmetStyle}
                          onChange={(helmetStyle) => change({ helmetStyle })}
                        />
                      )}
                    </Pick>
                  </>
                )}
                {tab === 'bike' && (
                  <>
                    <Pick title={m.world_rider_paint()}>
                      {(id) => (
                        <Swatches
                          labelId={id}
                          shop={shop}
                          kind="bike"
                          values={BIKE_COLOURS}
                          value={look.bike}
                          onChange={(bike) => change({ bike })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_frame()}>
                      {(id) => (
                        <Styles
                          labelId={id}
                          kind="frame"
                          shop={shop}
                          values={FRAMES}
                          labels={FRAME_LABELS}
                          value={look.frame}
                          onChange={(frame) => change({ frame })}
                        />
                      )}
                    </Pick>
                    <Pick title={m.world_rider_wheels()}>
                      {(id) => (
                        <Styles
                          labelId={id}
                          kind="wheels"
                          shop={shop}
                          values={WHEELS}
                          labels={WHEEL_LABELS}
                          value={look.wheels}
                          onChange={(wheels) => change({ wheels })}
                        />
                      )}
                    </Pick>
                  </>
                )}
              </div>
              <TryOn
                items={trying}
                shop={shop}
                onKeep={() => setLook(keep(look))}
              />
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
