import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { METRIC_REGISTRY } from '@openathlete/shared';

const docs = readFileSync(
  resolve(
    __dirname,
    '../../../../docs/content/docs/guides/statistics-science.mdx',
  ),
  'utf8',
);

/** One entry of the public page, split on its level-two headings */
const sections = docs.split('\n## ').slice(1);

describe('metric registry', () => {
  it('gives every figure a formula and a source', () => {
    for (const [key, metric] of Object.entries(METRIC_REGISTRY)) {
      expect(metric.formula, key).not.toBe('');
      expect(metric.sources.length, key).toBeGreaterThan(0);
    }
  });

  it('gives every figure its section on the public page: run scripts/generate-metric-docs.mjs', () => {
    // The whole section, not only its formula: two figures may share one
    // formula, and a figure whose section was never written would then pass
    // on the strength of its neighbour's
    for (const [key, metric] of Object.entries(METRIC_REGISTRY)) {
      const section = sections.find(
        (text) =>
          text.includes(metric.formula) &&
          metric.sources.every(({ url }) => text.includes(url)),
      );
      expect(section, key).toBeDefined();
    }
  });
});
