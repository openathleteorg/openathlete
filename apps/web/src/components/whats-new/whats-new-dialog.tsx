import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  isCoachTool,
  useFeaturePaywall,
} from '../supporter-perks/feature-paywall';
import { formatFeatureDay } from '../supporter-perks/format-feature-day';
import { EarlyAccessChip, SupporterMark } from '../supporter-perks/locks';
import { type WhatsNewItem, isPerkEntry, useWhatsNew } from './whats-new';

/** The dot of something unread, on the entry points of the view */
export function WhatsNewDot({ className }: { className?: string }) {
  return (
    <span
      data-whats-new-dot
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full bg-destructive', className)}
    />
  );
}

function Entry({
  entry,
  unread,
  onClose,
}: {
  entry: WhatsNewItem;
  unread: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const paywall = useFeaturePaywall();
  const { state, feature } = entry;
  const until =
    state?.availableToAllOn && formatFeatureDay(state.availableToAllOn);

  return (
    <li data-whats-new-entry={entry.id} className="space-y-3">
      <img
        src={entry.image}
        alt=""
        loading="lazy"
        className="aspect-[16/10] w-full rounded-lg border bg-muted object-cover object-top"
      />
      <div className="space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {unread && (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <WhatsNewDot />
              {m.whats_new_unread()}
            </span>
          )}
          <time dateTime={entry.date}>{formatFeatureDay(entry.date)}</time>
          {entry.audience === 'coach' && (
            <span>{m.whats_new_for_coaches()}</span>
          )}
        </p>
        <h3 className="text-base font-semibold text-pretty">{entry.title()}</h3>
        <p className="text-sm text-pretty text-muted-foreground">
          {entry.body()}
        </p>
      </div>
      {/* What the user's plan gives or misses, where a plan decides */}
      {state && feature && isPerkEntry(entry) && (
        <p
          data-whats-new-status={state.available ? 'have' : 'missing'}
          className="flex flex-wrap items-center gap-2 text-xs font-medium"
        >
          {state.locked &&
            (state.earlyAccess ? (
              <EarlyAccessChip feature={feature} />
            ) : (
              <SupporterMark feature={feature} />
            ))}
          {state.available &&
            (state.earlyAccess && until
              ? (isCoachTool(feature)
                  ? m.whats_new_status_early_have_coach
                  : m.whats_new_status_early_have)({ date: until })
              : m.whats_new_status_perk())}
        </p>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {state?.locked && feature && (
          <Button
            size="sm"
            className="h-11 md:h-8"
            onClick={() => paywall.open(feature, 'whats_new')}
          >
            {isCoachTool(feature)
              ? m.feature_gate_cta_coach()
              : m.feature_gate_cta()}
          </Button>
        )}
        {entry.path && !state?.locked && (
          <Button
            size="sm"
            variant="outline"
            className="h-11 md:h-8"
            onClick={() => {
              onClose();
              navigate(entry.path as string);
            }}
          >
            {m.whats_new_open()}
          </Button>
        )}
      </div>
    </li>
  );
}

function Entries({ onClose }: { onClose: () => void }) {
  const { entries, unread, markSeen } = useWhatsNew();
  // What was unread when the view opened keeps its mark while it is open
  const [fresh] = useState(unread);
  const [filter, setFilter] = useState('all');
  useEffect(markSeen, [markSeen]);
  const perks = entries.filter(isPerkEntry);
  const shown = filter === 'perks' ? perks : entries;

  return (
    <>
      {/* Nothing to tell apart on an instance that sells nothing */}
      {perks.length > 0 && (
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList className="h-11 w-full md:h-9">
            <TabsTrigger value="all">{m.whats_new_filter_all()}</TabsTrigger>
            <TabsTrigger value="perks" data-whats-new-filter="perks">
              {m.whats_new_filter_supporter()}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      <ul className="space-y-8">
        {shown.map((entry) => (
          <Entry
            key={entry.id}
            entry={entry}
            unread={fresh.has(entry.id)}
            onClose={onClose}
          />
        ))}
      </ul>
    </>
  );
}

/** What shipped lately, and what the user's plan gives them of it */
export function WhatsNewDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        mobileFullscreen
        data-whats-new
        className="max-h-[85vh] content-start sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>{m.whats_new_title()}</DialogTitle>
          <DialogDescription>{m.whats_new_description()}</DialogDescription>
        </DialogHeader>
        <Entries onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
