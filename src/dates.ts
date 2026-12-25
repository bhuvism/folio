const DAY = 86_400_000;

/** Whole days from today to a YYYY-MM-DD date; negative once it has passed. */
export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "15 days", "4 months" or "2 years": rounded down, so never more time than there is. */
export function span(days: number): string {
  const n = Math.abs(days);
  if (n < 60) return plural(n, 'day');
  return n < 730 ? plural(Math.floor(n / 30.44), 'month') : plural(Math.floor(n / 365.25), 'year');
}

export const when = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 ? `in ${span(days)}` : `${span(days)} ago`);

export const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v));

/** An all-day calendar event with a reminder some days before. */
export function calendarEvent(title: string, date: string, remindDays: number, now = new Date()): string {
  const compact = (iso: string) => iso.replaceAll('-', '');
  const next = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
  const safe = title.replace(/[\\;,]/g, '\\$&').replace(/\s+/g, ' ');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Folio//EN', 'BEGIN:VEVENT', `UID:${crypto.randomUUID()}@folio`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(next)}`, `SUMMARY:${safe}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${safe}`, `TRIGGER:-P${remindDays}D`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
