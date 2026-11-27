import { daysBetween, localDate, nowIso, weekdayPt } from './time';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function dayLabel(ymd: string, now: Date = new Date()): string {
  const today = localDate(nowIso(now));
  const diff = daysBetween(ymd, today);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  const [y, m, d] = ymd.split('-');
  return `${cap(weekdayPt(ymd))}, ${d}/${m}${y !== today.slice(0, 4) ? `/${y}` : ''}`;
}

/** Agrupa itens já ordenados por created_at DESC em seções por dia local. */
export function groupByDay<T extends { createdAt: string }>(items: T[], now: Date = new Date()): { title: string; data: T[] }[] {
  const out: { title: string; data: T[]; key: string }[] = [];
  for (const it of items) {
    const key = localDate(it.createdAt);
    const last = out.at(-1);
    if (last && last.key === key) last.data.push(it);
    else out.push({ key, title: dayLabel(key, now), data: [it] });
  }
  return out.map(({ title, data }) => ({ title, data }));
}
