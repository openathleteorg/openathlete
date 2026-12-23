import client, { routes } from '@/utils/axios';

import type {
  CreateWorkoutBlockDto,
  RenameWorkoutBlockDto,
  WorkoutBlockDto,
} from '@openathlete/shared';

export class WorkoutBlockAPI {
  static async list(): Promise<WorkoutBlockDto[]> {
    const res = await client.get(routes.workoutBlock.all);
    return res.data;
  }

  static async create(body: CreateWorkoutBlockDto): Promise<WorkoutBlockDto> {
    const res = await client.post(routes.workoutBlock.all, body);
    return res.data;
  }

  static async rename({
    id,
    body,
  }: {
    id: number;
    body: RenameWorkoutBlockDto;
  }): Promise<void> {
    await client.patch(routes.workoutBlock.one(id), body);
  }

  static async remove(id: number): Promise<void> {
    await client.delete(routes.workoutBlock.one(id));
  }
}
