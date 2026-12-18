import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { Send } from 'lucide-react';
import posthog from 'posthog-js';
import { useState } from 'react';
import { toast } from 'sonner';

import { SettingsPanel, SettingsSection } from './settings-section';

// Brands we do not sync yet; the answers feed the "Connector requests" pie
// chart in PostHog
const REQUESTABLE_CONNECTORS = [
  'Amazfit / Zepp',
  'Bryton',
  'Concept2 Logbook',
  'Decathlon',
  'Final Surge',
  'Fitbit',
  'FORM',
  'Google Health Connect',
  'Hammerhead Karoo',
  'Huawei Health',
  'intervals.icu',
  'Komoot',
  'MyWhoosh',
  'Nolio',
  'Oura',
  'Peloton',
  'Rouvy',
  'Runalyze',
  'Samsung Health',
  'Stryd',
  'TrainerRoad',
  'TrainingPeaks',
  'Ultrahuman',
  'Wahoo',
  'Wahoo SYSTM',
  'WHOOP',
  'Withings',
  'Xert',
  'Zwift',
];
const OTHER = 'other';

/**
 * Lets users ask for a connector we lack. Requests go to PostHog only, so the
 * section is hidden where it is not running (self-hosted, no consent).
 */
export function ConnectorRequestSection() {
  const [choice, setChoice] = useState('');
  const [custom, setCustom] = useState('');

  if (!posthog.__loaded) return null;

  const isOther = choice === OTHER;
  const connector = (isOther ? custom.trim() : choice).slice(0, 60);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!connector) return;
    posthog.capture(AnalyticsEvent.connector_requested, {
      connector,
      custom: isOther,
    });
    toast.success(m.connector_request_sent({ connector }));
    setChoice('');
    setCustom('');
  };

  return (
    <SettingsSection
      title={m.connector_request_title()}
      description={m.connector_request_help()}
    >
      <SettingsPanel padded>
        <form
          onSubmit={submit}
          className="flex flex-col gap-3 sm:flex-row"
          data-connector-request
        >
          <Select value={choice} onValueChange={setChoice}>
            <SelectTrigger
              className="min-h-11 sm:w-64"
              aria-label={m.connector_request_title()}
            >
              <SelectValue placeholder={m.connector_request_placeholder()} />
            </SelectTrigger>
            <SelectContent>
              {REQUESTABLE_CONNECTORS.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
              <SelectItem value={OTHER}>
                {m.connector_request_other()}
              </SelectItem>
            </SelectContent>
          </Select>
          {isOther && (
            <Input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              maxLength={60}
              placeholder={m.connector_request_other_placeholder()}
              aria-label={m.connector_request_other()}
              className="min-h-11 sm:flex-1"
              autoFocus
            />
          )}
          <Button type="submit" className="min-h-11" disabled={!connector}>
            <Send className="size-4" />
            {m.connector_request_submit()}
          </Button>
        </form>
      </SettingsPanel>
    </SettingsSection>
  );
}
