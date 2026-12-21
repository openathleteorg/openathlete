import { EventAPI } from '@/api/event';
import { AiSetupDialog } from '@/components/ai-settings';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { fitWithin } from '@/utils/image-resize';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { getDateLocale } from '@/utils/locales';
import { deviceTimeZone, localDateKey } from '@/utils/time-zone';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  AiInsightKind,
  CreateEventDto,
  Feature,
  PLAN_IMPORT_MAX_IMAGE_CHARS,
  PLAN_IMPORT_MAX_TEXT,
  SPORT_TYPE,
  planImportResultSchema,
  trainingObjectivesSchema,
} from '@openathlete/shared';

import { formatCompactDuration } from '../calendar/utils/week-summary';
import { FormProvider } from '../hook-form';
import { RHFDatePicker } from '../hook-form/rhf-date-picker';
import { RHFTextarea } from '../hook-form/rhf-textarea';
import { EarlyAccessChip } from '../supporter-perks/locks';
import { TrainingObjectives } from '../training-objectives';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { SparklesIcon } from '../ui/sparkles-icon';
import { AiHelp } from './ai-help';
import { AiInsightWaiting } from './ai-insight-waiting';
import { useAiInsightFlow } from './use-ai-insight-flow';

const formSchema = z.object({
  text: z.string().trim().max(PLAN_IMPORT_MAX_TEXT),
  startDate: z.date(),
});
type FormValues = z.infer<typeof formSchema>;

/** What the review shows of a session; the rest goes to the API as is */
const sessionSchema = z
  .object({
    name: z.string(),
    startDate: z.string(),
    endDate: z.string(),
    sport: z.nativeEnum(SPORT_TYPE).optional(),
    goalDuration: z.number().nullable().optional(),
    description: z.string().optional(),
    objectives: trainingObjectivesSchema,
  })
  .passthrough();
type Session = z.infer<typeof sessionSchema>;

const parsePlan = (result: unknown) => {
  const plan = planImportResultSchema.safeParse(result);
  if (!plan.success) return null;
  const sessions = z.array(sessionSchema).safeParse(plan.data.sessions);
  return sessions.success
    ? { sessions: sessions.data, remarks: plan.data.remarks }
    : null;
};

/**
 * A photo or screenshot as a JPEG data URL the API accepts: smaller and
 * smaller until it fits its limit.
 */
async function toDataUrl(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const [side, quality] of [
      [1600, 0.8],
      [1280, 0.7],
      [1024, 0.6],
      [800, 0.5],
    ]) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) break;
      // JPEG has no transparency: a white background instead of black
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length <= PLAN_IMPORT_MAX_IMAGE_CHARS) return url;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('Image too large');
}

/** The plan already added or set aside on this device: not offered again */
const handledKey = (athleteId?: number) =>
  `oa.planImport.handled.${athleteId ?? 'me'}`;
const readHandled = (athleteId?: number) => {
  try {
    return window.localStorage.getItem(handledKey(athleteId));
  } catch {
    return null;
  }
};

interface P {
  open: boolean;
  onClose: () => void;
  /** The day the plan starts from when it names none */
  date: Date;
  /** A coach on an athlete's calendar; absent on one's own */
  athleteId?: number;
}

/**
 * Turns a plan pasted as text, or a photo or screenshot of one, into
 * sessions. The AI only proposes: the user checks the list, then adds what
 * they keep to the calendar.
 */
export function PlanImportDialog({ open, onClose, date, athleteId }: P) {
  const queryClient = useQueryClient();
  const feature = athleteId
    ? Feature.AI_COACH_PLAN_PASTE
    : Feature.AI_PLAN_IMPORT;
  const subject = { kind: AiInsightKind.PLAN_IMPORT, athleteId } as const;
  const flow = useAiInsightFlow({
    subject,
    feature,
    place: 'plan_import',
    parse: parsePlan,
  });
  const [image, setImage] = useState<string | null>(null);
  const [handled, setHandled] = useState(() => readHandled(athleteId));
  const [unchecked, setUnchecked] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const methods = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { text: '', startDate: date },
  });
  useEffect(() => {
    if (open) methods.reset({ text: '', startDate: date });
    // On opening only: the day clicked is the plan's first day
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A plan dealt with is the past: the form comes back
  const done = flow.insight?.requestedAt === handled;
  const status = done ? 'idle' : flow.status;
  const plan = status === 'ready' ? flow.result : null;

  const setAside = () => {
    const requestedAt = flow.insight?.requestedAt ?? null;
    setHandled(requestedAt);
    setUnchecked(new Set());
    setImage(null);
    try {
      if (requestedAt) {
        window.localStorage.setItem(handledKey(athleteId), requestedAt);
      }
    } catch {
      // Blocked storage: the plan is offered again on the next visit only
    }
  };

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      setImage(await toDataUrl(file));
    } catch {
      toast.error(m.ai_plan_import_image_failed());
    }
  };

  const onSubmit = methods.handleSubmit(({ text, startDate }) => {
    if (!text && !image) {
      methods.setError('text', { message: m.ai_plan_import_empty() });
      return;
    }
    const timeZone = deviceTimeZone();
    flow.start({
      ...(text ? { text } : {}),
      ...(image ? { image } : {}),
      startDate: localDateKey(startDate),
      locale: getLocale(),
      ...(timeZone ? { timeZone } : {}),
    });
  });

  const kept = (plan?.sessions ?? []).filter(
    (_, index) => !unchecked.has(index),
  );

  const addToCalendar = async () => {
    setAdding(true);
    let added = 0;
    try {
      // One after the other: the order of a day's sessions is theirs
      for (const session of kept) {
        await EventAPI.createEvent({
          ...session,
          startDate: new Date(session.startDate),
          endDate: new Date(session.endDate),
        } as unknown as CreateEventDto);
        added++;
      }
      toast.success(m.ai_plan_import_added({ count: added }));
      setAside();
      onClose();
    } catch {
      toast.error(m.ai_plan_import_add_failed({ count: added }));
    } finally {
      setAdding(false);
      if (added > 0) void queryClient.invalidateQueries();
    }
  };

  const formatDay = (iso: string) =>
    new Date(iso).toLocaleDateString(getDateLocale(getLocale()), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        mobileFullscreen
        className={`sm:max-w-2xl ${status === 'pending' ? 'overflow-visible' : 'max-h-[90vh] overflow-y-auto'}`}
        data-plan-import
      >
        <div
          className={
            status === 'pending' ? 'ai-rotating-brand-border-dialog' : ''
          }
        >
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <SparklesIcon className="size-4" />
              {m.ai_plan_import_title()}
              <EarlyAccessChip feature={feature} />
              <AiHelp feature={feature} />
            </DialogTitle>
            <DialogDescription>
              {plan
                ? m.ai_plan_import_review_description()
                : m.ai_plan_import_description()}
            </DialogDescription>
          </DialogHeader>

          {status === 'pending' && (
            <AiInsightWaiting
              className="pt-4"
              lines={5}
              steps={[
                m.ai_plan_import_step_read(),
                m.ai_plan_import_step_structure(),
                m.ai_plan_import_step_zones(),
              ]}
            />
          )}

          {(status === 'idle' || status === 'failed') && (
            <FormProvider methods={methods} onSubmit={onSubmit}>
              <div className="space-y-4 pt-3">
                {status === 'failed' && (
                  <p
                    className="text-sm text-pretty text-destructive"
                    role="alert"
                  >
                    {flow.errorMessage}
                    {flow.errorDetail ? ` (${flow.errorDetail})` : ''}
                  </p>
                )}
                <RHFTextarea
                  name="text"
                  label={m.ai_plan_import_text_label()}
                  placeholder={m.ai_plan_import_text_placeholder()}
                  className="min-h-[140px]"
                  maxLength={PLAN_IMPORT_MAX_TEXT}
                />
                {methods.formState.errors.text?.message && (
                  <p role="alert" className="text-destructive text-sm">
                    {String(methods.formState.errors.text.message)}
                  </p>
                )}
                <div className="space-y-2">
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      void pickImage(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                  {image ? (
                    <div className="relative inline-block">
                      <img
                        src={image}
                        alt={m.ai_plan_import_image_alt()}
                        className="max-h-40 rounded-md border"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        className="absolute top-1 right-1 size-11 md:size-8"
                        aria-label={m.ai_plan_import_image_remove()}
                        onClick={() => setImage(null)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 md:h-9"
                      onClick={() => fileInput.current?.click()}
                    >
                      <ImagePlus className="size-4" />
                      {m.ai_plan_import_image_add()}
                    </Button>
                  )}
                </div>
                <RHFDatePicker
                  name="startDate"
                  label={m.ai_plan_import_start_label()}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={onClose}>
                    {m.cancel()}
                  </Button>
                  <Button type="submit" data-plan-import-submit>
                    {m.ai_plan_import_submit()}
                  </Button>
                </div>
              </div>
            </FormProvider>
          )}

          {plan && (
            <div className="space-y-4 pt-3" data-plan-import-review>
              {plan.remarks.length > 0 && (
                <div className="space-y-1 rounded-md bg-muted/60 p-3 text-sm">
                  <p className="font-medium">{m.ai_plan_import_remarks()}</p>
                  <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                    {plan.remarks.map((remark) => (
                      <li key={remark}>{remark}</li>
                    ))}
                  </ul>
                </div>
              )}
              {plan.sessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {m.ai_plan_import_none()}
                </p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {plan.sessions.map((session: Session, index) => (
                    <li key={index}>
                      <label className="flex min-h-11 cursor-pointer items-start gap-3 p-3">
                        <Checkbox
                          className="mt-0.5"
                          checked={!unchecked.has(index)}
                          onCheckedChange={(checked) =>
                            setUnchecked((current) => {
                              const next = new Set(current);
                              if (checked) next.delete(index);
                              else next.add(index);
                              return next;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1 space-y-0.5 text-sm">
                          <span className="block font-medium break-words">
                            {session.name}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {[
                              formatDay(session.startDate),
                              session.sport && sportTypeLabelMap[session.sport],
                              session.goalDuration
                                ? formatCompactDuration(session.goalDuration)
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {session.description && (
                            <span className="line-clamp-2 block text-xs text-pretty text-muted-foreground">
                              {session.description}
                            </span>
                          )}
                        </span>
                      </label>
                      {!!session.objectives?.length && (
                        <div className="pb-3 pl-10 pr-3">
                          <TrainingObjectives objectives={session.objectives} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-pretty text-muted-foreground">
                {m.ai_plan_import_review_hint()}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={adding}
                  onClick={setAside}
                >
                  {m.ai_plan_import_restart()}
                </Button>
                <Button
                  type="button"
                  isLoading={adding}
                  disabled={kept.length === 0}
                  onClick={() => void addToCalendar()}
                  data-plan-import-add
                >
                  {m.ai_plan_import_add({ count: kept.length })}
                </Button>
              </div>
            </div>
          )}
        </div>
        <AiSetupDialog {...flow.setup} analyticsSource={flow.place} />
      </DialogContent>
    </Dialog>
  );
}
