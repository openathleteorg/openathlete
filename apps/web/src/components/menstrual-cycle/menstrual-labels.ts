import { m } from '@/paraglide/messages';
import { isAxiosError } from 'axios';

import {
  MENSTRUAL_FLOW,
  MENSTRUAL_REGULARITY,
  MENSTRUAL_SYMPTOM,
  MENSTRUAL_SYMPTOM_SEVERITY,
} from '@openathlete/shared';

export const FLOW_LABELS: Record<MENSTRUAL_FLOW, () => string> = {
  [MENSTRUAL_FLOW.NONE]: m.menstrual_flow_none,
  [MENSTRUAL_FLOW.SPOTTING]: m.menstrual_flow_spotting,
  [MENSTRUAL_FLOW.LIGHT]: m.menstrual_flow_light,
  [MENSTRUAL_FLOW.MEDIUM]: m.menstrual_flow_medium,
  [MENSTRUAL_FLOW.HEAVY]: m.menstrual_flow_heavy,
};

export const SYMPTOM_LABELS: Record<MENSTRUAL_SYMPTOM, () => string> = {
  [MENSTRUAL_SYMPTOM.CRAMPS]: m.menstrual_symptom_cramps,
  [MENSTRUAL_SYMPTOM.BACK_PAIN]: m.menstrual_symptom_back_pain,
  [MENSTRUAL_SYMPTOM.HEADACHE]: m.menstrual_symptom_headache,
  [MENSTRUAL_SYMPTOM.BREAST_TENDERNESS]: m.menstrual_symptom_breast_tenderness,
  [MENSTRUAL_SYMPTOM.BLOATING]: m.menstrual_symptom_bloating,
  [MENSTRUAL_SYMPTOM.DIGESTIVE]: m.menstrual_symptom_digestive,
  [MENSTRUAL_SYMPTOM.NAUSEA]: m.menstrual_symptom_nausea,
  [MENSTRUAL_SYMPTOM.FATIGUE]: m.menstrual_symptom_fatigue,
  [MENSTRUAL_SYMPTOM.POOR_SLEEP]: m.menstrual_symptom_poor_sleep,
  [MENSTRUAL_SYMPTOM.MOOD_CHANGES]: m.menstrual_symptom_mood_changes,
};

export const SEVERITIES: readonly { value: number; label: () => string }[] = [
  {
    value: MENSTRUAL_SYMPTOM_SEVERITY.ABSENT,
    label: m.menstrual_severity_absent,
  },
  { value: MENSTRUAL_SYMPTOM_SEVERITY.MILD, label: m.menstrual_severity_mild },
  {
    value: MENSTRUAL_SYMPTOM_SEVERITY.MODERATE,
    label: m.menstrual_severity_moderate,
  },
  {
    value: MENSTRUAL_SYMPTOM_SEVERITY.SEVERE,
    label: m.menstrual_severity_severe,
  },
];

export const REGULARITY_LABELS: Record<MENSTRUAL_REGULARITY, () => string> = {
  [MENSTRUAL_REGULARITY.UNKNOWN]: m.menstrual_regularity_unknown,
  [MENSTRUAL_REGULARITY.REGULAR]: m.menstrual_regularity_regular,
  [MENSTRUAL_REGULARITY.IRREGULAR]: m.menstrual_regularity_irregular,
};

export const periodErrorMessage = (error: unknown): string =>
  isAxiosError(error) && error.response?.status === 409
    ? m.menstrual_period_overlap()
    : m.menstrual_save_failed();
