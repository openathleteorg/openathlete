import { useCreateCoachNoteMutation } from '@/api/coach-note';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { Check, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  AiInsightKind,
  Feature,
  noteSuggestionsSchema,
} from '@openathlete/shared';

import { AiInsightCard } from './ai-insight-card';
import { useAiInsightFlow } from './use-ai-insight-flow';

/**
 * Notes the AI suggests keeping about an athlete, in the coach's notebook.
 * Nothing is saved until the coach adds a suggestion.
 */
export function NoteSuggestions({
  athleteId,
  className,
}: {
  athleteId: number;
  className?: string;
}) {
  const createNote = useCreateCoachNoteMutation();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const flow = useAiInsightFlow({
    subject: { kind: AiInsightKind.NOTE_SUGGESTIONS, athleteId },
    feature: Feature.AI_NOTE_SUGGESTIONS,
    place: 'note_suggestions',
    parse: (result) => noteSuggestionsSchema.safeParse(result).data ?? null,
  });

  const add = (note: { title: string; content: string }) =>
    createNote.mutate(
      { ...note, athleteId, pinned: false },
      {
        onSuccess: () => setAdded((titles) => new Set(titles).add(note.title)),
        onError: () => toast.error(m.coach_note_save_failed()),
      },
    );

  return (
    <AiInsightCard
      flow={flow}
      className={className}
      title={m.ai_note_suggestions_title()}
      description={m.ai_note_suggestions_description()}
      cta={m.ai_note_suggestions_cta()}
      steps={[
        m.ai_note_suggestions_step_read(),
        m.ai_note_suggestions_step_compare(),
        m.ai_insight_step_write(),
      ]}
      footnote={() => m.ai_note_suggestions_footnote()}
    >
      {({ notes }) =>
        notes.length === 0 ? (
          <p className="text-muted-foreground">
            {m.ai_note_suggestions_none()}
          </p>
        ) : (
          <ul className="space-y-2">
            {notes.map((note) => (
              <li
                key={note.title}
                className="flex items-start gap-3 rounded-md bg-muted/60 p-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-medium break-words">{note.title}</p>
                  <p className="text-pretty text-muted-foreground">
                    {note.content}
                  </p>
                </div>
                {added.has(note.title) ? (
                  <span className="flex h-11 shrink-0 items-center gap-1 text-xs text-muted-foreground md:h-8">
                    <Check className="size-4" />
                    {m.ai_note_suggestions_added()}
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-11 shrink-0 md:h-8"
                    disabled={createNote.isPending}
                    onClick={() => add(note)}
                  >
                    <Plus className="size-4" />
                    {m.ai_note_suggestions_add()}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )
      }
    </AiInsightCard>
  );
}
