import type { WorldItem } from '@openathlete/shared';

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;

/** What an item looks like, small: its colour, or a mark of its kind */
export function ItemThumb({ item }: { item: WorldItem }) {
  return typeof item.value === 'number' ? (
    <span
      className="size-7 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)]"
      style={{ background: hex(item.value) }}
    />
  ) : (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--w-surface)] text-[13px]">
      {item.kind === 'design'
        ? '✦'
        : item.kind === 'helmetStyle'
          ? '◓'
          : item.kind === 'wheels'
            ? '◎'
            : '△'}
    </span>
  );
}
