import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/contexts/auth';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import {
  connectAppleHealth,
  disconnectAppleHealth,
  readAppleHealthState,
  runAppleHealthSync,
  subscribeAppleHealth,
} from '@/utils/apple-health';
import { getDateFnsLocale } from '@/utils/locales';
import {
  SettingsPanel,
  SettingsRow,
} from '@/views/dashboard/settings-view/settings-section';
import { useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import {
  CheckCircle2,
  HeartPulse,
  Link2,
  Link2Off,
  RefreshCw,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

/**
 * Apple Health in Settings > Connections, in the iOS app only: connecting
 * asks iOS for access, then imports the last 30 days and keeps syncing.
 */
export function AppleHealthSection() {
  const { user } = useAuthContext();
  const userId = user?.userId;
  const queryClient = useQueryClient();
  const state = useSyncExternalStore(subscribeAppleHealth, () =>
    userId === undefined
      ? null
      : JSON.stringify(readAppleHealthState(userId) ?? null),
  );
  const parsed = state ? JSON.parse(state) : null;
  const [busy, setBusy] = useState<'connect' | 'sync' | null>(null);
  if (userId === undefined) return null;

  const sync = async () => {
    setBusy('sync');
    try {
      const result = await runAppleHealthSync(userId, queryClient);
      toast.success(
        result?.imported
          ? m.apple_health_synced_workouts({ count: result.imported })
          : m.apple_health_up_to_date(),
      );
    } catch {
      toast.error(m.apple_health_sync_failed());
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    setBusy('connect');
    try {
      await connectAppleHealth(userId);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message === 'APPLE_HEALTH_UNAVAILABLE'
          ? m.apple_health_unavailable()
          : m.apple_health_sync_failed(),
      );
      setBusy(null);
      return;
    }
    toast.success(m.apple_health_connected_toast());
    await sync();
  };

  const logo = (
    <div className="flex size-10 items-center justify-center text-foreground">
      <HeartPulse className="size-6" aria-hidden />
    </div>
  );

  if (!parsed)
    return (
      <SettingsPanel>
        <SettingsRow
          leading={logo}
          title={m.apple_health_name()}
          description={m.apple_health_description()}
        >
          <Button
            variant="outline"
            size="sm"
            onClick={connect}
            disabled={busy !== null}
          >
            <Link2 className="size-4" />
            {m.connect()}
          </Button>
        </SettingsRow>
      </SettingsPanel>
    );

  return (
    <SettingsPanel>
      <SettingsRow
        leading={logo}
        title={m.apple_health_name()}
        description={
          <span className="flex items-center gap-1.5 text-green-600 dark:text-green-400">
            <CheckCircle2 className="size-3.5 shrink-0" />
            {parsed.lastSyncAt
              ? m.apple_health_last_sync({
                  when: formatDistanceToNow(new Date(parsed.lastSyncAt), {
                    addSuffix: true,
                    locale: getDateFnsLocale(getLocale()),
                  }),
                })
              : m.connected_and_syncing()}
          </span>
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={sync}
          disabled={busy !== null}
        >
          <RefreshCw
            className={busy === 'sync' ? 'size-4 animate-spin' : 'size-4'}
          />
          {busy === 'sync'
            ? m.apple_health_syncing()
            : m.apple_health_sync_now()}
        </Button>
      </SettingsRow>
      <SettingsRow stacked description={m.apple_health_connected_help()}>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive-foreground"
          onClick={() => disconnectAppleHealth(userId)}
          disabled={busy !== null}
        >
          <Link2Off className="size-4" />
          {m.disconnect()}
        </Button>
      </SettingsRow>
    </SettingsPanel>
  );
}
