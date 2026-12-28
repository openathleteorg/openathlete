export enum MENSTRUAL_FLOW {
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

export enum MENSTRUAL_REGULARITY {
  /** Too few complete cycles to tell */
  UNKNOWN = 'UNKNOWN',
  REGULAR = 'REGULAR',
  IRREGULAR = 'IRREGULAR',
}
