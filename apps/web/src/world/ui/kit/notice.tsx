import { cn } from '@/utils/shadcn';
import type { ReactNode } from 'react';

import { IconTile } from './icon-tile';

/** A short news card: a block done, a sensor back, a record */
export function Notice({
  icon,
  color,
  title,
  detail,
  className,
}: {
  icon: ReactNode;
  color: string;
  title: string;
  detail?: string;
  className?: string;
}) {
  return (
    <div className={cn('w-notice', className)}>
      <IconTile color={color} size="sm">
        {icon}
      </IconTile>
      <div>
        <b className="w-notice-title">{title}</b>
        {detail && <span className="w-notice-detail">{detail}</span>}
      </div>
    </div>
  );
}
