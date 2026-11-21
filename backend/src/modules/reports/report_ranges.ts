/**
 * Date ranges for the dashboard and reports, in India days (Asia/Kolkata, UTC+05:30, no daylight
 * saving). Pure functions, unit tested.
 */
export const DASHBOARD_RANGES = ['today', '7d', '30d'] as const;
export const REPORT_RANGES = ['7d', '30d', '90d'] as const;
export type RangeKey = (typeof DASHBOARD_RANGES)[number] | (typeof REPORT_RANGES)[number];

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export interface DateRange {
  key: RangeKey;
  /** First instant of the first India day of the range (inclusive). */
  from: Date;
  /** `now` (exclusive end). */
  to: Date;
  /** The same length just before `from`, for the "vs previous" figures. */
  previousFrom: Date;
  /** India days of the range, oldest first, as YYYY-MM-DD. */
  days: string[];
}

export function daysOf(key: RangeKey): number {
  return key === 'today' ? 1 : Number(key.replace('d', ''));
}

/** The India calendar day of an instant, YYYY-MM-DD. */
export function indiaDay(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight India time at the start of the India day of `at`. */
export function startOfIndiaDay(at: Date): Date {
  return new Date(Date.parse(`${indiaDay(at)}T00:00:00.000Z`) - IST_OFFSET_MS);
}

/** "today" is today so far; "7d" is today and the 6 India days before it; and so on. */
export function rangeOf(key: RangeKey, now: Date = new Date()): DateRange {
  const count = daysOf(key);
  const from = new Date(startOfIndiaDay(now).getTime() - (count - 1) * DAY_MS);
  const days: string[] = [];
  for (let i = 0; i < count; i += 1) days.push(indiaDay(new Date(from.getTime() + i * DAY_MS + 1)));
  return { key, from, to: now, previousFrom: new Date(from.getTime() - count * DAY_MS), days };
}

/** Change against the previous period in percent with one decimal; null when there was nothing before. */
export function changePercent(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** A spreadsheet-safe CSV cell: quoted, inner quotes doubled, formula starts neutralised. */
export function csvCell(value: unknown): string {
  let text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : '';
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvOf(header: readonly string[], rows: ReadonlyArray<readonly unknown[]>): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Rupees with two decimals from integer paise, for CSV files. */
export function rupees(paise: number): string {
  return (paise / 100).toFixed(2);
}
