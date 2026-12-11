// Simulated time as people read it.

const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');

/** 12.5s, 4:05, 3:04:05 or 2d 03:04. */
export function fmt(t: number) {
  if (t < 60) return `${t.toFixed(1)}s`;
  const d = Math.floor(t / 86400), h = (t % 86400) / 3600, m = (t % 3600) / 60, s = t % 60;
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}`;
  return h >= 1 ? `${Math.floor(h)}:${pad(m)}:${pad(s)}` : `${Math.floor(m)}:${pad(s)}`;
}
