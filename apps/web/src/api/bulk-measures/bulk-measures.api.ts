import client, { routes } from '@/utils/axios';

import {
  BulkLatestDto,
  BulkMeasuresResultDto,
  SaveBulkMeasuresDto,
} from '@openathlete/shared';

export class BulkMeasuresAPI {
  static async save(body: SaveBulkMeasuresDto): Promise<BulkMeasuresResultDto> {
    return (await client.post(routes.bulkMeasures.save, body)).data;
  }

  static async undo(batchId: number): Promise<{ restored: number }> {
    return (await client.post(routes.bulkMeasures.undo(batchId))).data;
  }

  static async latest(keys: string[]): Promise<BulkLatestDto> {
    return (
      await client.get(routes.bulkMeasures.latest, {
        params: { keys: keys.join(',') },
      })
    ).data;
  }
}
