import { useGetConnectedProvidersQuery } from '@/api/provider';
import { Button } from '@/components/ui/button';
import { useSidebar } from '@/components/ui/sidebar';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { garminReconnectText } from '@/utils/garmin-reconnect';
import { Link } from 'react-router-dom';

/**
 * Stays until the athlete has connected Garmin again: their connection ends
 * with the Garmin app the instance is moving away from
 */
export function GarminReconnectNotice() {
  const { state, isMobile } = useSidebar();
  const text = garminReconnectText(useGetConnectedProvidersQuery().data);
  if (!text || (state === 'collapsed' && !isMobile)) return null;

  return (
    <div role="status" className="rounded-md border bg-background p-3 text-sm">
      <p>{text}</p>
      <Button asChild variant="outline" size="sm" className="mt-2 w-full">
        <Link to={`${getPath(['dashboard', 'settings'])}?tab=connectors`}>
          {m.garmin_reconnect_cta()}
        </Link>
      </Button>
    </div>
  );
}
