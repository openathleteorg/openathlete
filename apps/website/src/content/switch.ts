/**
 * The platforms with a "Switch to OpenAthlete" page: how to bring plans,
 * library and metrics over with the app's import (Settings > Connectors >
 * Import from another platform). Imports are free on every plan, forever.
 *
 * Texts live in the message catalogs under `switch_<prefix>_…`, shared
 * labels under `switch_…`. The counts say how many numbered messages each
 * list has.
 */
import { DOCS_URL } from '@/config';

export interface SwitchSource {
  slug: string;
  name: string;
  /** Message key prefix: `switch_<prefix>_…`. */
  prefix: string;
  /** Its "OpenAthlete vs" page, under /compare. */
  compare: string;
  /** Heading id of its section in the docs guide. */
  docsAnchor: string;
  steps: number;
  comes: number;
  stays: number;
  faqs: number;
}

export const IMPORT_GUIDE_URL = `${DOCS_URL}/docs/guides/import-from-another-platform`;

export const SWITCH_SOURCES: readonly SwitchSource[] = [
  {
    slug: 'trainingpeaks',
    name: 'TrainingPeaks',
    prefix: 'tp',
    compare: 'trainingpeaks',
    docsAnchor: 'trainingpeaks',
    steps: 4,
    comes: 4,
    stays: 2,
    faqs: 4,
  },
  {
    slug: 'intervals-icu',
    name: 'intervals.icu',
    prefix: 'icu',
    compare: 'intervals-icu',
    docsAnchor: 'intervals-icu',
    steps: 3,
    comes: 4,
    stays: 2,
    faqs: 4,
  },
  // No full export: sessions come out one by one, history through the watch
  {
    slug: 'nolio',
    name: 'Nolio',
    prefix: 'nolio',
    compare: 'nolio',
    docsAnchor: 'nolio',
    steps: 3,
    comes: 2,
    stays: 2,
    faqs: 4,
  },
  {
    slug: 'final-surge',
    name: 'Final Surge',
    prefix: 'fs',
    compare: 'final-surge',
    docsAnchor: 'final-surge',
    steps: 3,
    comes: 2,
    stays: 2,
    faqs: 4,
  },
];

export function findSwitchSource(slug: string): SwitchSource | undefined {
  return SWITCH_SOURCES.find((source) => source.slug === slug);
}

/** The switch page of a compared platform, when it has one. */
export function switchSourceFor(compareSlug: string): SwitchSource | undefined {
  return SWITCH_SOURCES.find((source) => source.compare === compareSlug);
}

export function importGuideUrl(source?: SwitchSource): string {
  return source ? `${IMPORT_GUIDE_URL}#${source.docsAnchor}` : IMPORT_GUIDE_URL;
}
