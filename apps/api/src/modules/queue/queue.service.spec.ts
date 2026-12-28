import { QueueService } from './queue.service';

type State = 'waiting' | 'delayed' | 'active' | 'completed' | 'failed';

/** A queue holding jobs in these states, by id */
function setup(
  states: Record<string, State>,
  data: Record<string, { athleteId: number; plannedOnly?: boolean }> = {},
) {
  const removed: string[] = [];
  const updated: Record<string, unknown> = {};
  const queue = {
    getJob: jest.fn(async (id: string) =>
      states[id]
        ? {
            data: data[id] ?? { athleteId: 9 },
            getState: async () => states[id],
            remove: async () => {
              removed.push(id);
            },
            updateData: async (next: unknown) => {
              updated[id] = next;
            },
          }
        : undefined,
    ),
    add: jest.fn(async () => undefined),
  };
  const logger = { error: jest.fn() };
  const service = Object.create(QueueService.prototype) as QueueService;
  Object.assign(service, {
    trainingLoadRecalcQueue: queue,
    tilesBackfillQueue: queue,
    logger,
  });
  return { service, queue, removed, updated, logger };
}

const BASE = 'training-load-recalc-9';
const NEXT = `${BASE}-next`;
const PBASE = 'training-load-power-tss-recalc-9';
const PNEXT = `${PBASE}-next`;
const added = (queue: ReturnType<typeof setup>['queue']) =>
  queue.add.mock.calls.map(
    (call) =>
      (call as unknown as [string, unknown, { jobId: string }])[2].jobId,
  );

describe('addTrainingLoadRecalcJob', () => {
  it('queues a run a minute later when there is none', async () => {
    const { service, queue } = setup({});
    await service.addTrainingLoadRecalcJob(9);
    expect(queue.add).toHaveBeenCalledWith(
      'recalc',
      { athleteId: 9 },
      { jobId: BASE, delay: 60_000 },
    );
  });

  it.each(['waiting', 'delayed'] as const)(
    'lets a %s run take the request',
    async (state) => {
      const { service, queue } = setup({ [BASE]: state });
      await service.addTrainingLoadRecalcJob(9);
      expect(queue.add).not.toHaveBeenCalled();
    },
  );

  it('queues one follow-up behind a run under way', async () => {
    const { service, queue } = setup({ [BASE]: 'active' });
    await service.addTrainingLoadRecalcJob(9);
    expect(added(queue)).toEqual([NEXT]);
  });

  it('lets the follow-up take further requests', async () => {
    const { service, queue } = setup({ [BASE]: 'active', [NEXT]: 'delayed' });
    await service.addTrainingLoadRecalcJob(9);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it.each(['completed', 'failed'] as const)(
    'takes over the id of a %s run',
    async (state) => {
      const { service, queue, removed } = setup({ [BASE]: state });
      await service.addTrainingLoadRecalcJob(9);
      expect(removed).toEqual([BASE]);
      expect(added(queue)).toEqual([BASE]);
    },
  );

  it('logs instead of failing the caller when Redis is unreachable', async () => {
    const { service, queue, logger } = setup({});
    queue.getJob.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    await expect(service.addTrainingLoadRecalcJob(9)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('ECONNREFUSED'),
    );
  });

  it('queues a run of the planned sessions alone', async () => {
    const { service, queue } = setup({});
    await service.addTrainingLoadRecalcJob(9, { plannedOnly: true });
    expect(queue.add).toHaveBeenCalledWith(
      'recalc',
      { athleteId: 9, plannedOnly: true },
      { jobId: BASE, delay: 60_000 },
    );
  });

  it('grows a waiting run of the planned sessions into a full one', async () => {
    const { service, queue, updated } = setup(
      { [BASE]: 'delayed' },
      { [BASE]: { athleteId: 9, plannedOnly: true } },
    );
    await service.addTrainingLoadRecalcJob(9);
    expect(queue.add).not.toHaveBeenCalled();
    expect(updated).toEqual({ [BASE]: { athleteId: 9 } });
  });

  it('lets a waiting full run take a request for the planned sessions', async () => {
    const { service, queue, updated } = setup({ [BASE]: 'waiting' });
    await service.addTrainingLoadRecalcJob(9, { plannedOnly: true });
    expect(queue.add).not.toHaveBeenCalled();
    expect(updated).toEqual({});
  });

  it('queues behind the follow-up when that one is running', async () => {
    const { service, queue, removed } = setup({
      [BASE]: 'completed',
      [NEXT]: 'active',
    });
    await service.addTrainingLoadRecalcJob(9);
    expect(removed).toEqual([BASE]);
    expect(added(queue)).toEqual([BASE]);
  });
});

describe('addTrainingPlanApplyJob', () => {
  it('gives each job an id of its own, not the queue counter', async () => {
    const add = jest.fn(
      async (_name: string, _data: unknown, opts: { jobId: string }) => ({
        id: opts.jobId,
      }),
    );
    const service = Object.create(QueueService.prototype) as QueueService;
    Object.assign(service, { trainingPlanApplyQueue: { add } });
    const data = {
      userId: 1,
      plan: {},
      targets: [],
      options: {},
    } as unknown as Parameters<QueueService['addTrainingPlanApplyJob']>[0];

    const first = await service.addTrainingPlanApplyJob(data);
    const second = await service.addTrainingPlanApplyJob(data);

    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    expect(add.mock.calls[0][1]).toMatchObject({ results: [], failures: [] });
  });
});

describe('getTrainingPlanApplyJob', () => {
  it('never calls a job completed with results read before its end', async () => {
    // The last athlete is done between the two reads
    let ended = false;
    const service = Object.create(QueueService.prototype) as QueueService;
    const read = <T>(before: T, after: T) => {
      const value = ended ? after : before;
      ended = true;
      return value;
    };
    const job = (results: unknown[]) => ({
      data: { userId: 1, results },
      getState: async () => read('active', 'completed'),
    });
    Object.assign(service, {
      trainingPlanApplyQueue: {
        getJob: async () => read(job(['first']), job(['first', 'last'])),
        getJobState: async () => read('active', 'completed'),
      },
    });

    const status = await service.getTrainingPlanApplyJob('a', 1);

    expect(status).toMatchObject({
      state: 'active',
      results: ['first', 'last'],
    });
  });
});

describe('addTrainingLoadPowerTssRecalcJob', () => {
  it('queues a POWER_TSS run a minute later when there is none', async () => {
    const { service, queue } = setup({});
    await service.addTrainingLoadPowerTssRecalcJob(9);
    expect(queue.add).toHaveBeenCalledWith(
      'recalc',
      { athleteId: 9, powerTss: true },
      { jobId: PBASE, delay: 60_000 },
    );
  });

  it.each(['waiting', 'delayed'] as const)(
    'lets a %s POWER_TSS run take the request',
    async (state) => {
      const { service, queue } = setup({ [PBASE]: state });
      await service.addTrainingLoadPowerTssRecalcJob(9);
      expect(queue.add).not.toHaveBeenCalled();
    },
  );

  it('queues one follow-up behind a POWER_TSS run under way', async () => {
    const { service, queue } = setup({ [PBASE]: 'active' });
    await service.addTrainingLoadPowerTssRecalcJob(9);
    expect(added(queue)).toEqual([PNEXT]);
  });

  it.each(['completed', 'failed'] as const)(
    'takes over the id of a %s POWER_TSS run',
    async (state) => {
      const { service, queue, removed } = setup({ [PBASE]: state });
      await service.addTrainingLoadPowerTssRecalcJob(9);
      expect(removed).toEqual([PBASE]);
      expect(added(queue)).toEqual([PBASE]);
    },
  );

  it('never collapses with a TRIMP recalculation, in either direction', async () => {
    // The FTP-change run must not be absorbed by a waiting TRIMP one…
    const ftp = setup({ [BASE]: 'waiting' });
    await ftp.service.addTrainingLoadPowerTssRecalcJob(9);
    expect(added(ftp.queue)).toEqual([PBASE]);
    // …and a waiting POWER_TSS run must not absorb the TRIMP request
    const trimp = setup({ [PBASE]: 'waiting' });
    await trimp.service.addTrainingLoadRecalcJob(9);
    expect(added(trimp.queue)).toEqual([BASE]);
  });

  it('logs instead of failing the caller when Redis is unreachable', async () => {
    const { service, queue, logger } = setup({});
    queue.getJob.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    await expect(
      service.addTrainingLoadPowerTssRecalcJob(9),
    ).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('ECONNREFUSED'),
    );
  });
});

describe('training load recalculation progress', () => {
  it.each(['waiting', 'delayed', 'active'] as const)(
    'follows a %s run or follow-up',
    async (state) => {
      for (const id of [BASE, NEXT, PBASE, PNEXT]) {
        const { service, queue } = setup({ [id]: state });
        expect(await service.isTrainingLoadRecalculationPending(9)).toBe(true);
        expect(queue.add).not.toHaveBeenCalled();
      }
    },
  );
  it('finishes only when every run has completed or is absent', async () => {
    const { service } = setup({
      [BASE]: 'completed',
      [NEXT]: 'failed',
      [PBASE]: 'completed',
      [PNEXT]: 'failed',
    });
    expect(await service.isTrainingLoadRecalculationPending(9)).toBe(false);
    expect(await setup({}).service.isTrainingLoadRecalculationPending(9)).toBe(
      false,
    );
  });
});

describe('addTilesBackfillJob', () => {
  const ID = 'tiles-backfill-9';

  it('queues one reading of the history per athlete', async () => {
    const { service, queue } = setup({});
    await service.addTilesBackfillJob(9);
    expect(queue.add).toHaveBeenCalledWith(
      'read',
      { athleteId: 9 },
      { jobId: ID },
    );
  });

  it.each(['waiting', 'delayed', 'active'] as const)(
    'leaves a %s reading alone',
    async (state) => {
      const { service, queue, removed } = setup({ [ID]: state });
      await service.addTilesBackfillJob(9);
      expect(queue.add).not.toHaveBeenCalled();
      expect(removed).toEqual([]);
    },
  );

  it.each(['completed', 'failed'] as const)(
    'takes over the id of a %s reading',
    async (state) => {
      const { service, queue, removed } = setup({ [ID]: state });
      await service.addTilesBackfillJob(9);
      expect(removed).toEqual([ID]);
      expect(queue.add).toHaveBeenCalledTimes(1);
    },
  );

  it('does not fail the maps when the queue is down', async () => {
    const { service, queue, logger } = setup({});
    queue.add.mockRejectedValueOnce(new Error('down'));
    await expect(service.addTilesBackfillJob(9)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalled();
  });
});
