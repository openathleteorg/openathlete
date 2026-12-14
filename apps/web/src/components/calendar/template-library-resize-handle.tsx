import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useRef, useState } from 'react';

import {
  TEMPLATE_LIBRARY_DEFAULT_WIDTH,
  TEMPLATE_LIBRARY_MIN_WIDTH,
  TEMPLATE_LIBRARY_WIDTH_STEP,
  maxTemplateLibraryWidth,
} from './utils/template-library-width';

type Props = {
  width: number;
  viewportWidth: number;
  /** Follows the pointer; the parent clamps */
  onResize: (width: number) => void;
  /** The width to keep once the viewer lets go */
  onResizeEnd: (width: number) => void;
  onResizingChange: (resizing: boolean) => void;
};

/**
 * The right edge of the template library, dragged to widen it so long
 * workout names fit. Works as a slider from the keyboard; a double click
 * brings back the default width.
 */
export function TemplateLibraryResizeHandle({
  width,
  viewportWidth,
  onResize,
  onResizeEnd,
  onResizingChange,
}: Props) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const widthAt = (event: PointerEvent<HTMLDivElement>) =>
    drag.current
      ? drag.current.startWidth + event.clientX - drag.current.startX
      : width;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width };
    setDragging(true);
    onResizingChange(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onResize(widthAt(event));
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onResizeEnd(widthAt(event));
    drag.current = null;
    setDragging(false);
    onResizingChange(false);
  };

  const max = maxTemplateLibraryWidth(viewportWidth);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - TEMPLATE_LIBRARY_WIDTH_STEP,
      ArrowRight: width + TEMPLATE_LIBRARY_WIDTH_STEP,
      Home: TEMPLATE_LIBRARY_MIN_WIDTH,
      End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onResizeEnd(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={m.template_library_resize()}
      aria-valuenow={width}
      aria-valuemin={TEMPLATE_LIBRARY_MIN_WIDTH}
      aria-valuemax={max}
      title={m.template_library_resize()}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onResizeEnd(TEMPLATE_LIBRARY_DEFAULT_WIDTH)}
      className={cn(
        // Wider than it looks, so it is easy to grab
        'absolute inset-y-0 -right-1.5 z-10 w-3 cursor-col-resize touch-none select-none outline-none',
        'after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors',
        'hover:after:bg-sidebar-ring focus-visible:after:bg-ring',
        dragging && 'after:bg-sidebar-ring',
      )}
      data-template-library-resize
    />
  );
}
