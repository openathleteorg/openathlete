import { useRemindToConnectMutation } from '@/api/coach';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isAxiosError } from 'axios';
import { toast } from 'sonner';

import { CONNECT_REMINDER_EVERY_DAYS } from '@openathlete/shared';

const DAY_MS = 24 * 3_600_000;

/** Whether the athlete got a reminder too recently for another one */
const remindedRecently = (remindedAt: string | null, now: number) =>
  remindedAt !== null &&
  now - new Date(remindedAt).getTime() < CONNECT_REMINDER_EVERY_DAYS * DAY_MS;

/**
 * Next to "no watch connected": the coach emails the athlete a reminder, or
 * reads when the last one left (the API allows one every few days).
 */
export function ConnectReminder({
  athleteId,
  name,
  remindedAt,
}: {
  athleteId: number;
  name: string;
  remindedAt: string | null;
}) {
  const remind = useRemindToConnectMutation();

  if (remindedAt && remindedRecently(remindedAt, Date.now())) {
    return (
      <span className="text-muted-foreground text-xs" data-connect-reminded>
        {m.coach_alert_reminded_on({
          date: new Date(remindedAt).toLocaleDateString(getLocale(), {
            day: 'numeric',
            month: 'long',
          }),
        })}
      </span>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 max-md:h-11"
      aria-label={m.coach_alert_remind_label({ name })}
      data-connect-remind
      disabled={remind.isPending}
      onClick={() =>
        remind.mutate(athleteId, {
          onSuccess: () =>
            toast.success(m.coach_connect_reminder_sent({ name })),
          onError: (error) =>
            toast.error(
              isAxiosError(error) && error.response?.status === 429
                ? m.reminder_too_soon()
                : m.reminder_failed(),
            ),
        })
      }
    >
      {m.coach_alert_remind()}
    </Button>
  );
}
