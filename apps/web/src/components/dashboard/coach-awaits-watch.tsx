import { InsightBanner } from '@/components/ui/insight-banner';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { useNavigate } from 'react-router-dom';

/** Who coaches the athlete, and the one step their sessions wait for */
export function CoachAwaitsWatch({
  coach,
  onDismiss,
  className,
}: {
  coach: string;
  /** The athlete has no watch: the banner leaves */
  onDismiss: () => void;
  className?: string;
}) {
  const navigate = useNavigate();
  return (
    <div data-coach-awaits-watch className={className}>
      <InsightBanner
        text={m.coached_connect_prompt({ coach })}
        actions={[
          {
            label: m.coached_connect_action(),
            onClick: () =>
              navigate(`${getPath(['dashboard', 'settings'])}?tab=connectors`),
          },
          { label: m.onboarding_connect_none(), onClick: onDismiss },
        ]}
      />
    </div>
  );
}
