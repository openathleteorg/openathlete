import { hapticSelection } from '@/utils/haptics';
import { cn } from '@/utils/shadcn';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as React from 'react';

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  );
}

/**
 * Where the selected trigger is, for the pill that slides under it. Radix
 * keeps the selection to itself, so it is read from the DOM.
 */
function useActiveBox(list: React.RefObject<HTMLDivElement | null>) {
  const [box, setBox] = React.useState<React.CSSProperties>();
  React.useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const measure = () => {
      const active = element.querySelector<HTMLElement>(
        '[data-slot="tabs-trigger"][data-state="active"]',
      );
      setBox(
        active
          ? {
              width: active.offsetWidth,
              height: active.offsetHeight,
              transform: `translate(${active.offsetLeft}px, ${active.offsetTop}px)`,
            }
          : undefined,
      );
      // A row wider than the screen scrolls: the selection stays in sight
      if (active && element.scrollWidth > element.clientWidth) {
        element.scrollTo?.({
          left:
            active.offsetLeft - (element.clientWidth - active.offsetWidth) / 2,
          behavior: 'smooth',
        });
      }
    };
    measure();
    const selection = new MutationObserver(measure);
    selection.observe(element, {
      attributes: true,
      attributeFilter: ['data-state'],
      childList: true,
      subtree: true,
    });
    const size =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(measure);
    size?.observe(element);
    return () => {
      selection.disconnect();
      size?.disconnect();
    };
  }, [list]);
  return box;
}

function TabsList({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const box = useActiveBox(ref);
  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      className={cn(
        'bg-muted text-muted-foreground scrollbar-hide relative inline-flex h-9 w-fit max-w-full items-center justify-start overflow-x-auto rounded-lg p-[3px] max-md:h-11 max-md:rounded-xl',
        className,
      )}
      {...props}
    >
      {box && (
        <span
          aria-hidden
          data-slot="tabs-indicator"
          className="bg-background dark:bg-foreground/20 pointer-events-none absolute top-0 left-0 rounded-md shadow-sm transition-[transform,width,height] duration-(--motion-base) ease-app motion-reduce:transition-none max-md:rounded-[0.5625rem]"
          style={box}
        />
      )}
      {children}
    </TabsPrimitive.List>
  );
}

function TabsTrigger({
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring text-foreground dark:text-muted-foreground dark:data-[state=active]:text-foreground relative z-[1] inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 max-md:h-full max-md:px-3 max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-[5px] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 cursor-pointer",
        className,
      )}
      onClick={(event) => {
        hapticSelection();
        onClick?.(event);
      }}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('min-w-0 flex-1 outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
