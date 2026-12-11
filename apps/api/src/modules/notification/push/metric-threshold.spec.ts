import { METRIC_TYPE } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { METRIC_LABELS } from '../metric-labels';
import { metricThresholdNotification } from './metric-threshold';

describe('metric threshold push', () => {
  it('names every metric in every language', () => {
    for (const language of Object.values(Language))
      for (const type of Object.values(METRIC_TYPE))
        expect(METRIC_LABELS[language][type]).toBeTruthy();
  });

  it('says which bound was crossed', () => {
    expect(
      metricThresholdNotification(
        Language.EN,
        'Léa',
        'SKIN_TEMP_DEVIATION',
        1.24,
        {
          min: null,
          max: 0.5,
        },
      ).body,
    ).toMatch(/1\.2, above 0\.5$/);
  });
});
