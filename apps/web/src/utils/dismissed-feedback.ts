const KEY = 'dismissed_activity_feedback';
/** Only the activities of the last day are asked about */
const KEPT = 50;

/** Activities whose rating dialog was closed on this device: asked once */
export function dismissedFeedback(): Set<number> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set();
  }
}

export function dismissFeedback(eventId: number): Set<number> {
  const ids = [...dismissedFeedback().add(eventId)].slice(-KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Storage full or refused: dismissed until the next visit
  }
  return new Set(ids);
}
