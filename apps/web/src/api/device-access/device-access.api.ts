import client, { routes } from '@/utils/axios';

import { DeviceAccess } from '@openathlete/shared';

export class DeviceAccessAPI {
  static async getDevices(): Promise<DeviceAccess[]> {
    const res = await client.get(routes.deviceAccess.list);
    return res.data;
  }

  static async removeDevice(mcpGrantId: number): Promise<void> {
    await client.delete(routes.deviceAccess.one(mcpGrantId));
  }
}
