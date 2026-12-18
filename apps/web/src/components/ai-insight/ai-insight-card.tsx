import { AiSetupDialog } from '@/components/ai-settings';
import { Button } from '@/components/ui/button';
import { SparklesIcon } from '@/components/ui/sparkles-icon';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';
import { RefreshCw, X } from 'lucide-react';
import { ReactNode } from 'react';

import { EarlyAccessChip, SupporterMark } from '../supporter-perks/locks';
import { AiFeature, AiHelp } from './ai-help';
import { AiInsightWaiting } from './ai-insight-waiting';
import { AiInsightFlow } from './use-ai-insight-flow';

interface P<T> {
  flow: AiInsightFlow<T>;
  title: string;
  /** One sentence under the title before anything was written */
  description: string;
  /** The button that asks for the insight */
  cta: string;
  /** What the AI is doing while the user waits, in order */
  steps: string[];
  children: (result: T) => ReactNode;
  /** Small print under the result: its period, what it is not */
  footnote?: (result: T) => ReactNode;
  /** Lets the user close the invitation (not a result) */
  onDismiss?: () => void;
  className?: string;
}

/**
 * An AI insight where it is useful: an invitation, the wait, the result or
 * the failure, with its help one tap away. The brand colours turn around
 * the card while the AI writes.
 */
export function AiInsightCard<T>({
  flow,
  title,
  description,
  cta,
  steps,
  children,
  footnote,
  onDismiss,
  className,
}: P<T>) {
  if (flow.hidden) return null;
  const { status, result } = flow;

  return (
    <section
      data-ai-insight={flow.feature}
      data-ai-insight-status={status}
      className={cn(
        'space-y-3 rounded-lg border bg-card p-4',
        status === 'pending' && 'ai-rotating-brand-border-textarea',
        className,
      )}
    >
      {/* The invitation is one row on a laptop: above a calendar, every
        line it takes is a line of planning pushed off the screen */}
      <header className="flex flex-wrap items-start gap-2 md:flex-nowrap">
        <SparklesIcon className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {title}
            <EarlyAccessChip feature={flow.feature} />
            {flow.locked && <SupporterMark feature={flow.feature} />}
          </h3>
          {status === 'idle' && (
            <p className="text-sm text-pretty text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {status === 'idle' && (
          <div className="order-last basis-full pl-6 md:order-none md:basis-auto md:pl-0">
            <Button
              size="sm"
              className="h-11 md:h-8"
              onClick={() => flow.start()}
              data-ai-insight-start
            >
              {cta}
            </Button>
          </div>
        )}
        <div className="-my-1.5 -mr-2 flex shrink-0 items-center">
          {status === 'ready' && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 text-muted-foreground md:size-8"
              aria-label={m.ai_insight_refresh()}
              title={m.ai_insight_refresh()}
              onClick={flow.refresh}
            >
              <RefreshCw className="size-4" />
            </Button>
          )}
          <AiHelp feature={flow.feature as AiFeature} />
          {status === 'idle' && onDismiss && (
            <Button
              variant="ghost"
              size="icon"
              className="size-11 text-muted-foreground md:size-8"
              aria-label={m.feature_gate_dismiss()}
              onClick={onDismiss}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </header>

      {status === 'pending' && <AiInsightWaiting steps={steps} />}
      {status === 'failed' && (
        <div className="space-y-2" role="alert">
          <p className="text-sm text-pretty">{flow.errorMessage}</p>
          {flow.errorDetail && (
            <p className="text-xs break-words text-muted-foreground">
              {flow.errorDetail}
            </p>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-11 md:h-8"
            onClick={flow.refresh}
          >
            {m.ai_insight_retry()}
          </Button>
        </div>
      )}
      {status === 'ready' && result && (
        <div className="space-y-3 text-sm" data-ai-insight-result>
          {children(result)}
          <p className="text-xs text-pretty text-muted-foreground">
            {footnote?.(result)} {m.ai_insight_written_by_ai()}
          </p>
        </div>
      )}
      <AiSetupDialog {...flow.setup} analyticsSource={flow.place} />
    </section>
  );
}

/** A titled list of an insight; nothing when the list is empty */
export function AiInsightList({
  label,
  items,
}: {
  label?: string;
  items: string[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      {label && (
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
      )}
      <ul className="list-disc space-y-1 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** The one thing to take away: a next step, a tip */
export function AiInsightCallout({
  label,
  text,
}: {
  label: string;
  text: string;
}) {
  return (
    <p className="rounded-md bg-muted/60 p-2 text-pretty">
      <span className="font-medium">{label} </span>
      {text}
    </p>
  );
}
