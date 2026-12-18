'use client';

import type { HomeHeroVariant } from '@/components/home/hero-variants';
import { setExperimentVariant } from '@/utils/analytics';
import { useEffect } from 'react';

/** Flag key of the PostHog experiment that reads the home hero test. */
export const HOME_HERO_FLAG = 'home-hero-v2';

export function HeroExperiment({ variant }: { variant: HomeHeroVariant }) {
  useEffect(() => setExperimentVariant(HOME_HERO_FLAG, variant), [variant]);
  return null;
}
