import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { m } from '@/paraglide/messages';
import { type ReactNode, useState } from 'react';

import type { CreateWorkoutStepTarget } from '@openathlete/shared';

import { parseTargets } from './line-parse';
import { paceExamples } from './quick-add-text';
import { describeTargets } from './step-format';
import type { BuilderEnv } from './use-builder-env';

/**
 * A pace typed the way runners say it, "4:20-4:30/km", "95% VMA", in the
 * user's units: the shortest way to a pace target, without the form.
 */
export function PacePopover({
  env,
  trigger,
  onSubmit,
}: {
  env: BuilderEnv;
  trigger: ReactNode;
  onSubmit: (targets: CreateWorkoutStepTarget[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const examples = paceExamples(env);
  const parsed = text.trim() ? parseTargets(text, env) : null;
  const ready = !!parsed && parsed.length > 0;

  const submit = () => {
    if (!ready) return;
    onSubmit(parsed);
    setOpen(false);
    setText('');
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText('');
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 p-3"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <div className="flex gap-2">
          <Input
            autoFocus
            value={text}
            placeholder={examples[1] ?? examples[0]}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              submit();
            }}
            aria-label={m.builder_pace_label()}
            aria-invalid={!!text.trim() && parsed === null}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="font-mono"
            data-pace-input
          />
          <Button type="button" disabled={!ready} onClick={submit}>
            {m.target_form_add()}
          </Button>
        </div>
        <p className="mt-1.5 min-h-4 text-xs text-muted-foreground">
          {text.trim()
            ? parsed
              ? describeTargets(parsed, env) || m.builder_target_none()
              : m.builder_not_understood()
            : m.builder_pace_hint({ examples: examples.join(', ') })}
        </p>
      </PopoverContent>
    </Popover>
  );
}
