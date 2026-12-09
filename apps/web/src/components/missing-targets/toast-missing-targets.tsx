import { m } from '@/paraglide/messages';
import { missingTargetsOf } from '@/utils/missing-targets';
import { toast } from 'sonner';

import { MissingTargetsList } from './missing-targets-list';

/**
 * Explains a refusal for missing athlete targets in a toast. Returns false for
 * any other error, so the caller shows its own message.
 */
export function toastMissingTargets(error: unknown): boolean {
  const athletes = missingTargetsOf(error);
  if (!athletes) return false;
  toast.error(m.missing_targets_title(), {
    description: (
      <div className="space-y-1">
        <MissingTargetsList athletes={athletes} />
        <p>{m.missing_targets_hint()}</p>
      </div>
    ),
    // Long enough to read a few names
    duration: 12000,
  });
  return true;
}
