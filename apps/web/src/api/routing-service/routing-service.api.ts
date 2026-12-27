import client, { routes } from '@/utils/axios';

import type {
  RoutingServiceStatusDto,
  SaveRoutingKeyDto,
} from '@openathlete/shared';

export class RoutingServiceAPI {
  static async status(): Promise<RoutingServiceStatusDto> {
    const res = await client.get(routes.routingService.root);
    return res.data;
  }

  static async save(body: SaveRoutingKeyDto): Promise<RoutingServiceStatusDto> {
    const res = await client.put(routes.routingService.root, body);
    return res.data;
  }

  static async refresh(): Promise<RoutingServiceStatusDto> {
    const res = await client.post(routes.routingService.refresh);
    return res.data;
  }

  static async remove(): Promise<RoutingServiceStatusDto> {
    const res = await client.delete(routes.routingService.root);
    return res.data;
  }
}
