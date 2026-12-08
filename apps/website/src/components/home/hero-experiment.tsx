'use client';

import { setExperimentVariant } from '@/utils/analytics';
import { useEffect } from 'react';

/** Flag key of the PostHog experiment that reads the home hero test. */
export const HOME_HERO_FLAG = 'home-hero-title';

export type HomeHeroVariant = 'control' | 'test';

export function HeroExperiment({ variant }: { variant: HomeHeroVariant }) {
  useEffect(() => setExperimentVariant(HOME_HERO_FLAG, variant), [variant]);
  return null;
}
