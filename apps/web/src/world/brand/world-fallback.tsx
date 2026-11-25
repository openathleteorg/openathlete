import './world-brand.css';
import { WorldLoader } from './world-loader';

/** The World route while its chunk loads: night blue, as the curtain */
export function WorldFallback() {
  return (
    <div className="w-fallback" aria-hidden>
      <WorldLoader />
    </div>
  );
}
