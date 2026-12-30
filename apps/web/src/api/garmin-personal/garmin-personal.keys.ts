export const garminPersonalKeys = {
  incidents: (userId: number) => ['garmin-personal-incidents', userId] as const,
  metricsStatus: (userId: number) =>
    ['garmin-personal-metrics', userId] as const,
  status: (userId: number) => ['garmin-personal', userId] as const,
};
