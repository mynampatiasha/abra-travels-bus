/**
 * Shared date and time formatting in India Standard Time (Asia/Kolkata, UTC+05:30).
 * India does not observe Daylight Saving Time.
 */

export const INDIA_TIMEZONE = 'Asia/Kolkata';
export const INDIA_UTC_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/**
 * Returns today's calendar date in India as "YYYY-MM-DD".
 * Avoids UTC boundary bugs where 02:00 IST would otherwise resolve to yesterday in UTC.
 */
export function todayInIndia(clock: Date = new Date()): string {
  const ist = new Date(clock.getTime() + INDIA_UTC_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

/**
 * Formats an ISO string or Date into "24 Nov 2026" in Asia/Kolkata.
 */
export function formatIndiaDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  try {
    const d = typeof value === 'string' ? new Date(value) : value;
    if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
    return d.toLocaleDateString('en-IN', {
      timeZone: INDIA_TIMEZONE,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return typeof value === 'string' ? value : '';
  }
}

/**
 * Formats an ISO string or Date into "09:30 PM" (or "9:30 pm") in Asia/Kolkata.
 */
export function formatIndiaTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  try {
    const d = typeof value === 'string' ? new Date(value) : value;
    if (isNaN(d.getTime())) return typeof value === 'string' ? value : '';
    return d.toLocaleTimeString('en-IN', {
      timeZone: INDIA_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return typeof value === 'string' ? value : '';
  }
}

/**
 * Formats an ISO string or Date into "24 Nov 2026, 9:30 pm" in Asia/Kolkata.
 */
export function formatIndiaDateTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  const dateStr = formatIndiaDate(value);
  const timeStr = formatIndiaTime(value);
  if (!dateStr) return '';
  return timeStr ? `${dateStr}, ${timeStr}` : dateStr;
}
