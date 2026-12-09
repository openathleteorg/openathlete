import { useFeature } from '@/hooks/use-feature';

import { Feature } from '@openathlete/shared';

import { isWorldHidden } from '../can-ride';

export interface WorldEntry {
  /** A door to World may show here: a computer, and nothing to hide */
  shown: boolean;
  /** Shown with its lock: Supporters ride first while World is a beta */
  locked: boolean;
  /** The door opens: shown and not locked */
  open: boolean;
  isLoading: boolean;
}

/**
 * Whether the app's pages may point to World: never on a phone, a tablet
 * or in the iOS and Android apps, and by the user's rights elsewhere (see
 * FEATURES). Kept apart from the world itself so the pages do not load it.
 */
export function useWorldEntry(): WorldEntry {
  const feature = useFeature(Feature.WORLD);
  const shown = !isWorldHidden() && !feature.hidden;
  return {
    shown,
    locked: shown && feature.locked,
    open: shown && feature.available,
    isLoading: feature.isLoading,
  };
}
