import { catalogExercise } from '@openathlete/shared';

/**
 * The name to show for an exercise. The MCP stores the catalog's English name
 * when it gets none: that one is shown in the reader's language. A stored name
 * that differs was chosen by someone, and stays. So do custom exercises.
 */
export function exerciseName(
  ref: string | null | undefined,
  stored: string | null | undefined,
  /** The name in the reader's language, once the catalog is loaded */
  known: string | null | undefined,
): string {
  if (!stored) return known ?? '';
  const isDefault = !!ref && catalogExercise(ref)?.name === stored;
  return isDefault && known ? known : stored;
}
