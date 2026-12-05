export const garminPersonalKeys = {
  metricsStatus: (userId: number) =>
    ['garmin-personal-metrics', userId] as const,
  status: (userId: number) => ['garmin-personal', userId] as const,
};
