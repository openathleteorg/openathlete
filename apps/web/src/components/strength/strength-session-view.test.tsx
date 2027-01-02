import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import type { CreateWorkoutStepDto } from '@openathlete/shared';
import { WORKOUT_DURATION_TYPE, WORKOUT_STEP_TYPE } from '@openathlete/shared';

import { StrengthSessionView } from './strength-session-view';

const german = {
  id: 'barbell-full-squat',
  name: 'Tiefe Langhantel-Kniebeuge',
  bodyPart: 'upper legs',
  equipment: 'barbell',
  target: 'glutes',
  secondary: [],
  media: 0,
  steps: [],
};

vi.mock('@/api/exercise', () => ({
  useExerciseCatalogQuery: () => ({ data: { exercises: [german] } }),
  useCustomExercisesQuery: () => ({ data: [] }),
}));
vi.mock('@/hooks/use-units', () => ({
  useUnits: () => ({ unitSystem: 'METRIC' }),
}));

const squat = (name: string): CreateWorkoutStepDto => ({
  stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
  name,
  exerciseRef: 'c:barbell-full-squat',
  durationType: WORKOUT_DURATION_TYPE.REPS,
  durationValue: 5,
  targets: [],
});

const shown = (name: string) =>
  renderToStaticMarkup(<StrengthSessionView steps={[squat(name)]} />);

it('shows a session planned through the MCP in the language of the app', () => {
  const html = shown('Barbell full squat');
  expect(html).toContain('Tiefe Langhantel-Kniebeuge');
  expect(html).not.toContain('Barbell full squat');
});

it('keeps the name a session gives to an exercise', () => {
  expect(shown('Squat to the box')).toContain('Squat to the box');
});
