import { z } from 'zod';

import { SPORT_TYPE } from '../../misc';
import {
  type CreateWorkoutStepDto,
  createWorkoutStepDtoSchema,
} from './workout.dto';

const workoutBlockName = z.string().trim().min(1).max(80);

/** Steps a user keeps under a name, to add to the sessions they build */
export const createWorkoutBlockSchema = z.object({
  name: workoutBlockName,
  sport: z.nativeEnum(SPORT_TYPE),
  steps: z.array(createWorkoutStepDtoSchema).min(1).max(100),
});

export type CreateWorkoutBlockDto = z.infer<typeof createWorkoutBlockSchema>;

export const renameWorkoutBlockSchema = z.object({ name: workoutBlockName });

export type RenameWorkoutBlockDto = z.infer<typeof renameWorkoutBlockSchema>;

export interface WorkoutBlockDto {
  workoutBlockId: number;
  name: string;
  sport: SPORT_TYPE;
  steps: CreateWorkoutStepDto[];
}
