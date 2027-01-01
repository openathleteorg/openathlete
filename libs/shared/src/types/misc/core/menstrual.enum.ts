export enum MENSTRUAL_FLOW {
  /** Noted as no bleeding, unlike a flow left out */
  NONE = 'NONE',
  SPOTTING = 'SPOTTING',
  LIGHT = 'LIGHT',
  MEDIUM = 'MEDIUM',
  HEAVY = 'HEAVY',
}

/** Stored as text: a value can be added here without a migration */
export enum MENSTRUAL_SYMPTOM {
  CRAMPS = 'CRAMPS',
  BACK_PAIN = 'BACK_PAIN',
  HEADACHE = 'HEADACHE',
  BREAST_TENDERNESS = 'BREAST_TENDERNESS',
  BLOATING = 'BLOATING',
  DIGESTIVE = 'DIGESTIVE',
  NAUSEA = 'NAUSEA',
  FATIGUE = 'FATIGUE',
  POOR_SLEEP = 'POOR_SLEEP',
  MOOD_CHANGES = 'MOOD_CHANGES',
}

/** 0 says the symptom was absent, unlike a symptom left out */
export const MENSTRUAL_SYMPTOM_SEVERITY = {
  ABSENT: 0,
  MILD: 1,
  MODERATE: 2,
  SEVERE: 3,
} as const;

export enum MENSTRUAL_REGULARITY {
  /** Too few complete cycles to tell */
  UNKNOWN = 'UNKNOWN',
  REGULAR = 'REGULAR',
  IRREGULAR = 'IRREGULAR',
}
