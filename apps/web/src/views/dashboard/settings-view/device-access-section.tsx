import {
  useDeviceAccessQuery,
  useRemoveDeviceMutation,
} from '@/api/device-access';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { isAxiosError } from 'axios';
import { Smartphone, Trash } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { DeviceAccess } from '@openathlete/shared';

import {
  SettingsEmpty,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from './settings-section';

const formatDate = (date: Date | string) =>
  new Date(date).toLocaleDateString(getLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

function details(device: DeviceAccess): string {
  return [
    m.device_access_health(),
    // Phones often share a name ("iPhone"): the date tells them apart
    m.mcp_connected_on({ date: formatDate(device.createdAt) }),
    device.lastUsedAt
      ? m.mcp_last_used({ date: formatDate(device.lastUsedAt) })
      : m.mcp_never_used(),
  ].join(' · ');
}

/**
 * The devices that send data without a session. Hidden without any: the iOS
 * app adds them, there is nothing to set up here. A list that could not be
 * loaded says so, for someone here to remove a lost phone.
 */
export function DeviceAccessSection() {
  const { data: devices = [], error } = useDeviceAccessQuery();
  // Older servers have no devices: the iOS app works with them too
  const failed =
    !devices.length &&
    error &&
    !(isAxiosError(error) && error.response?.status === 404);
  const remove = useRemoveDeviceMutation();
  const [toRemove, setToRemove] = useState<DeviceAccess | null>(null);

  return (
    <>
      {failed && (
        <SettingsSection title={m.device_access_title()}>
          <SettingsEmpty>{m.offline_description()}</SettingsEmpty>
        </SettingsSection>
      )}
      {devices.length > 0 && (
        <SettingsSection
          title={m.device_access_title()}
          description={m.device_access_description()}
        >
          <SettingsPanel
            role="list"
            aria-label={m.device_access_title()}
            data-device-access
          >
            {devices.map((device) => (
              <SettingsRow
                key={device.mcpGrantId}
                role="listitem"
                leading={<Smartphone className="size-5" />}
                title={device.name}
                description={
                  <>
                    {details(device)}
                    {device.expiresAt &&
                      new Date(device.expiresAt) < new Date() && (
                        <span className="block text-destructive">
                          {m.device_access_expired()}
                        </span>
                      )}
                  </>
                }
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-w-11"
                  aria-label={`${m.remove()} ${device.name} (${formatDate(device.createdAt)})`}
                  onClick={() => setToRemove(device)}
                >
                  <Trash className="size-4" />
                  <span className="hidden sm:inline">{m.remove()}</span>
                </Button>
              </SettingsRow>
            ))}
          </SettingsPanel>
        </SettingsSection>
      )}

      <ConfirmAction
        open={toRemove !== null}
        onClose={() => setToRemove(null)}
        onConfirm={async () => {
          if (!toRemove) return;
          try {
            await remove.mutateAsync(toRemove.mcpGrantId);
            toast.success(m.device_access_removed());
          } catch {
            toast.error(m.device_access_remove_failed());
          }
          setToRemove(null);
        }}
        title={`${m.remove()} ${toRemove?.name ?? ''}`}
        message={m.device_access_remove_confirm()}
        isLoading={remove.isPending}
      >
        {toRemove && (
          <p className="mb-4 text-sm text-muted-foreground">
            {details(toRemove)}
          </p>
        )}
      </ConfirmAction>
    </>
  );
}
