export const formatClock = (seconds: number) => {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

export const formatKm = (meters: number) => (meters / 1000).toFixed(2);
export const formatKmh = (ms: number) => (ms * 3.6).toFixed(1);
export const formatGrade = (grade: number) =>
  `${(grade * 100).toFixed(1).replace('-0.0', '0.0')} %`;
