// Utilitários de data em pt-BR sem depender de Intl (Hermes/Android variam).

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO 8601 no fuso local do aparelho, sem milissegundos: 2026-11-24T14:32:00-03:00 */
export function nowIso(d: Date = new Date()): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** Data local (YYYY-MM-DD) de um ISO já gravado com offset local. */
export function localDate(iso: string): string {
  return iso.slice(0, 10);
}

function ymdToUtc(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function weekdayPt(dateYmd: string): string {
  return WEEKDAYS[ymdToUtc(dateYmd).getUTCDay()];
}

/** "terça, 24/11, 14:32" */
export function formatNoteStamp(iso: string): string {
  const ymd = localDate(iso);
  const [, m, d] = ymd.split('-');
  return `${weekdayPt(ymd)}, ${d}/${m}, ${iso.slice(11, 16)}`;
}

export function addDays(ymd: string, n: number): string {
  const dt = ymdToUtc(ymd);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** Diferença em dias de calendário: b - a. */
export function daysBetween(aYmd: string, bYmd: string): number {
  return Math.round((ymdToUtc(bYmd).getTime() - ymdToUtc(aYmd).getTime()) / 86_400_000);
}

/** Valida YYYY-MM-DD de verdade (rejeita 2026-02-30). */
export function isValidYmd(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return ymdToUtc(s).toISOString().slice(0, 10) === s;
}

/** Valida HH:mm. */
export function isValidHm(s: unknown): s is string {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

const SHORT_WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** "Sex, 27/11 às 10:00" (ano só quando diferente do atual). */
export function formatDateChip(ymd: string, time: string | null, now: Date = new Date()): string {
  const [y, m, d] = ymd.split('-');
  const wd = SHORT_WD[ymdToUtc(ymd).getUTCDay()];
  const year = y !== String(now.getFullYear()) ? `/${y}` : '';
  return `${wd}, ${d}/${m}${year}${time ? ` às ${time}` : ''}`;
}

/** 65400 → "1:05" */
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Calendário pronto para prompts: uma linha por dia, "YYYY-MM-DD = dia da semana", a partir de `fromYmd`. */
export function calendarPt(fromYmd: string, days: number): string {
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(fromYmd, i);
    return `${d} = ${weekdayPt(d)}${i === 0 ? ' (hoje)' : i === 1 ? ' (amanhã)' : ''}`;
  }).join('\n');
}
