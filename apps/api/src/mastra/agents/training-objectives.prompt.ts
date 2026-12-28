import { TRAINING_OBJECTIVES } from '@openathlete/shared';

export const TRAINING_OBJECTIVES_INSTRUCTIONS = `SESSION OBJECTIVES:
- Use only these language-independent values: ${TRAINING_OBJECTIVES.join(', ')}.
- Select the main training purposes supported by the session, usually one to four. Several can apply to the same session.
- Classify the whole session. Incidental warm-ups and cooldowns do not make it a RECOVERY session.
- Objectives describe the intended training focus, not a measured physiological effect.`;
