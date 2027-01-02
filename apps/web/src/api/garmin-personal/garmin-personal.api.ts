import client from '@/utils/axios';

import {
  ConnectGarminPersonal,
  GarminPersonalIncidents,
  GarminPersonalMetricsStatus,
  GarminPersonalPreferences,
  GarminPersonalStatus,
  GarminPersonalSync,
  GarminPersonalSyncResponse,
} from '@openathlete/shared';

const path = '/provider/garmin-personal';
export const GarminPersonalAPI = {
  incidents: (page: number) =>
    client
      .get<GarminPersonalIncidents>(`${path}/incidents`, { params: { page } })
      .then((r) => r.data),
  retryIncident: (id: number) =>
    client
      .post<GarminPersonalSyncResponse>(`${path}/incidents/${id}/retry`)
      .then((r) => r.data),
  metricsStatus: () =>
    client
      .get<GarminPersonalMetricsStatus>(`${path}/metrics`)
      .then((r) => r.data),
  syncMetrics: (body: GarminPersonalSync) =>
    client
      .post<GarminPersonalSyncResponse>(`${path}/metrics/sync`, body)
      .then((r) => r.data),
  status: () => client.get<GarminPersonalStatus>(path).then((r) => r.data),
  connect: (body: ConnectGarminPersonal) =>
    client.post<GarminPersonalStatus>(path, body).then((r) => r.data),
  preferences: (body: GarminPersonalPreferences) =>
    client.patch<GarminPersonalStatus>(path, body).then((r) => r.data),
  disconnect: () =>
    client.delete<GarminPersonalStatus>(path).then((r) => r.data),
  sync: (body: GarminPersonalSync) =>
    client
      .post<GarminPersonalSyncResponse>(`${path}/sync`, body)
      .then((r) => r.data),
};
