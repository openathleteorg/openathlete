import { describe, expect, it } from 'vitest';

import { FACES, FRAMES, randomLook } from './look';
import { rideModels } from './prewarm';

describe('the ride’s models, built ahead', () => {
  it('are the player’s own first, then every frame, every face and the fans', () => {
    const look = randomLook(() => 0.3);
    const tasks = rideModels(look);
    expect(tasks.slice(0, 2).map((task) => task.kind)).toEqual([
      'bike',
      'rider',
    ]);
    // All as the ride draws them
    expect(tasks.every((task) => task.detail === 'game')).toBe(true);
    const frames = tasks.flatMap((task) =>
      task.kind === 'bike' ? [task.spec.frame] : [],
    );
    expect([...frames].sort()).toEqual([...FRAMES].sort());
    const faces = tasks.flatMap((task) =>
      task.kind === 'rider' ? [task.spec.face] : [],
    );
    expect(new Set(faces)).toEqual(new Set(FACES));
    // The player's build under each face, then the twelve fans
    expect(faces).toHaveLength(FACES.length + 12);
  });
});
