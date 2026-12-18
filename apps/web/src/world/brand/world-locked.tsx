import { useFeaturePaywall } from '@/components/supporter-perks/feature-paywall';
import { formatFeatureDay } from '@/components/supporter-perks/format-feature-day';
import { useGateViewed } from '@/components/supporter-perks/gate-analytics';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import '@fontsource-variable/fredoka';
import { Link } from 'react-router-dom';

import { Feature, WORLD_ROUTE_LENGTHS } from '@openathlete/shared';

import island from './assets/world-locked.webp';
import './world-brand.css';
import './world-locked.css';
import { WorldLogo } from './world-logo';

const PLACE = 'world_page';

const Check = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path
      d="M5 12.5l4.5 4.5L19 7.5"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * World's door while Supporters ride first: the island itself behind the
 * words, what waits on it, and one button to the paywall. Its own chunk
 * (the picture and the game's type are for who meets the lock), and never
 * the game's: nothing of the 3D world is downloaded here.
 */
export default function WorldLocked() {
  const paywall = useFeaturePaywall();
  const { availableToAllOn } = useFeature(Feature.WORLD);
  useGateViewed(Feature.WORLD, true, PLACE);
  const routes = Object.keys(WORLD_ROUTE_LENGTHS).length;
  const points = [
    m.world_locked_point_1({ routes }),
    m.world_locked_point_2(),
    m.world_locked_point_3(),
    m.world_locked_point_4(),
  ];
  return (
    <main className="w-locked" data-locked-feature={Feature.WORLD}>
      <img className="w-locked-art" src={island} alt="" />
      <div className="w-locked-shade" />
      <div className="w-locked-body">
        <WorldLogo variant="stacked-animated" className="w-[220px]" />
        <p className="w-locked-kicker">{m.world_locked_kicker()}</p>
        <h1>{m.world_locked_title()}</h1>
        <p className="w-locked-lead">
          {availableToAllOn
            ? m.world_locked_body({ date: formatFeatureDay(availableToAllOn) })
            : m.feature_world_body()}
        </p>
        <ul>
          {points.map((point) => (
            <li key={point}>
              <Check />
              {point}
            </li>
          ))}
        </ul>
        <div className="w-locked-actions">
          <button
            type="button"
            className="w-locked-go"
            onClick={() => paywall.open(Feature.WORLD, PLACE)}
          >
            {m.world_locked_cta()}
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <path
                d="M5 12h14M13 6l6 6-6 6"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <Link to="/" className="w-locked-back">
            {m.world_error_back()}
          </Link>
        </div>
        <p className="w-locked-note">{m.world_locked_note()}</p>
      </div>
    </main>
  );
}
