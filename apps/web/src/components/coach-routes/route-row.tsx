import { ChevronRight } from 'lucide-react';
import type { ComponentProps } from 'react';

import { useRouteFacts } from './use-route-facts';

type Props = ComponentProps<'button'> & {
  route: { name: string } & Parameters<ReturnType<typeof useRouteFacts>>[0];
};

/** An activity or a kept route in a list, to open its map */
export function RouteRow({ route, ...props }: Props) {
  const facts = useRouteFacts();
  return (
    <button
      type="button"
      className="flex min-h-14 w-full min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50"
      {...props}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{route.name}</span>
        <span className="block text-sm text-muted-foreground tabular-nums">
          {facts(route)}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
