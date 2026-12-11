import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  canBulkDeleteWorkout,
  deleteWorkoutsSequentially,
} from './bulk-delete';

test('bulk selection excludes activities, races, notes and completed training', () => {
  assert.equal(
    canBulkDeleteWorkout({ type: 'TRAINING', relatedActivity: null }),
    true,
  );
  assert.equal(
    canBulkDeleteWorkout({ type: 'TRAINING', relatedActivityId: 42 }),
    false,
  );
  assert.equal(
    canBulkDeleteWorkout({ type: 'TRAINING', doneAt: new Date() }),
    false,
  );
  for (const type of ['ACTIVITY', 'COMPETITION', 'NOTE']) {
    assert.equal(canBulkDeleteWorkout({ type }), false);
  }
  assert.equal(
    canBulkDeleteWorkout({
      type: 'TRAINING',
      relatedActivity: { eventId: 42 },
    }),
    false,
  );
});

test('deletes each selected ID once and never overlaps requests', async () => {
  let active = 0;
  const called: number[] = [];
  const result = await deleteWorkoutsSequentially(
    [10, 11, 10, 12],
    async (id) => {
      active += 1;
      assert.equal(active, 1);
      called.push(id);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
    },
  );
  assert.deepEqual(called, [10, 11, 12]);
  assert.deepEqual(result, { deleted: [10, 11, 12], failed: [] });
});

test('continues after failures and reports only failed IDs for retry', async () => {
  const called: number[] = [];
  const first = await deleteWorkoutsSequentially([10, 11, 12], async (id) => {
    called.push(id);
    if (id === 11) throw new Error('Forbidden or provider failure');
  });
  assert.deepEqual(called, [10, 11, 12]);
  assert.deepEqual(first, { deleted: [10, 12], failed: [11] });
  const retried: number[] = [];
  const second = await deleteWorkoutsSequentially(first.failed, async (id) => {
    retried.push(id);
  });
  assert.deepEqual(retried, [11]);
  assert.deepEqual(second, { deleted: [11], failed: [] });
});

test('empty selection makes no requests', async () => {
  assert.deepEqual(
    await deleteWorkoutsSequentially([], () =>
      assert.fail('Unexpected delete'),
    ),
    { deleted: [], failed: [] },
  );
});
