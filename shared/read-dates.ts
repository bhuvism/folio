const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Day first, as written in India. Returns YYYY-MM-DD. */
export function dates(text: string): string[] {
  const found = text.matchAll(/(\d{4})-(\d{2})-(\d{2})|(\d{1,2})(?:st|nd|rd|th)?[\s/.-]+([a-z]{3,9}|\d{1,2})[\s/.,-]+(\d{4})/gi);
  return [...found].flatMap(([, y, m, d, day, month, year]) => {
    const mm = y ? Number(m) : /^\d/.test(month!) ? Number(month) : MONTHS.indexOf(month!.slice(0, 3).toLowerCase()) + 1;
    const iso = `${y ?? year}-${String(mm).padStart(2, '0')}-${String(y ? d : day).padStart(2, '0')}`;
    return isDate(iso) ? [iso] : [];
  });
}

export function isDate(iso: string): boolean {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(`${iso}T00:00:00Z`) : NaN;
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(iso);
}
