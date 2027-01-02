import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { compressActivityStream } from '../../../helpers/activity-stream';
import { readStream } from '../../../helpers/stored-stream';
import { ActivityPipelineContext } from '../types';
import { GapProcessor } from './gap.processor';

describe('GapProcessor', () => {
  it('keeps the recorded speed where the altitude is missing', async () => {
    // 3 m/s on the flat at 1000 m, the altitude lost for 100 s
    const time = Array.from({ length: 301 }, (_, i) => i);
    const stream = compressActivityStream({
      time,
      distance: time.map((t) => t * 3),
      altitude: time.map((t) => (t >= 100 && t < 200 ? null : 1000)),
    });
    const update = jest.fn();
    const prisma = {
      eventActivity: {
        findUnique: jest.fn().mockResolvedValue({ sport: 'RUNNING', stream }),
        update,
      },
    } as unknown as PrismaService;

    await new GapProcessor(prisma).run({
      eventActivityId: 1,
    } as ActivityPipelineContext);

    const { data } = update.mock.calls[0][0];
    const { gap, altitude } = (await readStream({
      stream: null,
      storedStream: data.storedStream.upsert.create,
    }))!;
    expect(altitude!.slice(99, 101)).toEqual([1000, null]);
    expect(altitude!.slice(199, 201)).toEqual([null, 1000]);
    expect(gap).toHaveLength(301);
    // 1000 m against a null read as 0 m would be a cliff at the gap's edges
    for (const speed of gap!) expect(speed).toBeCloseTo(3, 1);
    expect(data.averageGapSpeed).toBeCloseTo(3, 1);
  });
});
