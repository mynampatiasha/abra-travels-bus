/**
 * India Standard Time (Asia/Kolkata, UTC+05:30) date and time formatting.
 * India does not observe Daylight Saving Time, so the offset is always fixed (+05:30).
 */

export const INDIA_TIMEZONE = 'Asia/Kolkata';
export const INDIA_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Shifts an instant to the India wall-clock date.
 */
export function toIndiaTime(instant: Date | string): Date {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  if (isNaN(d.getTime())) return new Date();
  return new Date(d.getTime() + INDIA_OFFSET_MS);
}

/**
 * Returns today's calendar date in India as "YYYY-MM-DD".
 */
export function todayInIndia(clock: Date = new Date()): string {
  const ist = toIndiaTime(clock);
  return ist.toISOString().slice(0, 10);
}

/**
 * Formats into "YYYY-MM-DD HH:mm", e.g. "2026-11-24 21:30".
 */
export function formatIndiaYmdHm(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const ist = toIndiaTime(d);
  const iso = ist.toISOString(); // e.g. 2026-11-24T21:30:00.000Z
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/**
 * Formats into "24 Nov 2026, 9:30 pm".
 */
export function formatIndiaDayTime(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const ist = toIndiaTime(d);
  const day = ist.getUTCDate();
  const month = MONTHS_SHORT[ist.getUTCMonth()];
  const year = ist.getUTCFullYear();
  const rawHour = ist.getUTCHours();
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12;
  const minute = String(ist.getUTCMinutes()).padStart(2, '0');
  const suffix = rawHour < 12 ? 'am' : 'pm';
  return `${day} ${month} ${year}, ${hour12}:${minute} ${suffix}`;
}

/**
 * Formats into "24 Nov 2026".
 */
export function formatIndiaDate(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const ist = toIndiaTime(d);
  const day = ist.getUTCDate();
  const month = MONTHS_SHORT[ist.getUTCMonth()];
  const year = ist.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Formats into 12-hour time "9:30 pm".
 */
export function formatIndiaTime12(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const ist = toIndiaTime(d);
  const rawHour = ist.getUTCHours();
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12;
  const minute = String(ist.getUTCMinutes()).padStart(2, '0');
  const suffix = rawHour < 12 ? 'am' : 'pm';
  return `${hour12}:${minute} ${suffix}`;
}

/**
 * Formats into 24-hour time "21:30".
 */
export function formatIndiaTime24(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const ist = toIndiaTime(d);
  const hour = String(ist.getUTCHours()).padStart(2, '0');
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hour}:${min}`;
}
