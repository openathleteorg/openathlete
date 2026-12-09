import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';

import { WorldLoader } from '../brand/world-loader';
import { WorldLogo } from '../brand/world-logo';
import { LOADING_STAGES, type LoadingStage } from '../use-world-stage';

const MESSAGES: Record<LoadingStage, () => string> = {
  road: m.world_loading_road,
  hills: m.world_loading_hills,
  trees: m.world_loading_trees,
  tyres: m.world_loading_tyres,
};

/**
 * While the world builds: the logo opens its echoes, a bike rolls under
 * it (it never stops: see WorldLoader), and the bar follows the real
 * generation, stage by stage, with what is being done.
 */
export function LoadingScreen({
  stage,
  leaving,
}: {
  stage: LoadingStage;
  /** Fades out over the world once it is ready */
  leaving: boolean;
}) {
  const done = LOADING_STAGES.indexOf(stage) + (leaving ? 1 : 0);
  return (
    <div
      className={cn(
        'absolute inset-0 z-30 grid place-items-center bg-[var(--w-night)] transition-opacity duration-500',
        leaving && 'pointer-events-none opacity-0',
      )}
      role="status"
      aria-live="polite"
    >
      <div className="grid w-full max-w-md justify-items-center gap-7 px-8">
        <WorldLogo variant="stacked-animated" className="w-[min(280px,64vw)]" />
        <WorldLoader />
        <div className="grid w-[min(240px,60vw)] justify-items-center gap-4">
          {/* The only gradient of the interface: it moves */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--w-surface-2)]">
            <div
              className="w-loader-bar h-full rounded-full bg-[linear-gradient(90deg,var(--w-sky),var(--w-lilac),var(--w-sun),var(--w-mint))] transition-[width] duration-500 ease-out"
              // Never empty: the first stage is under way from the start
              style={{
                width: `${((done + 0.5) / (LOADING_STAGES.length + 0.5)) * 100}%`,
              }}
            />
          </div>
          <p className="text-sm text-[var(--w-mute)]">{MESSAGES[stage]()}</p>
        </div>
      </div>
    </div>
  );
}
