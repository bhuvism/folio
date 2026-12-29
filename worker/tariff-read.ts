import { dates } from '../shared/read-dates.ts';

/** Turns a tariff file into rates and rules. Nothing here guesses: what is unclear is flagged for a person. */

export interface ReadRate {
  section: string; code: string; name: string; room: string; unit: string;
  amount: number | null; amountText: string; stay: string; includes: string; source: string; problem: string | null;
}
export interface ReadRule { kind: string; value: string; text: string; source: string }
export interface ReadTariff {
  insurer: string; tpa: string; network: string; hospital: string; reference: string;
  validFrom: string | null; validTo: string | null; rates: ReadRate[]; rules: ReadRule[]; warnings: string[];
}

type Cell = string | number | boolean | Date | null;
interface Table { source: string; title: string; columns: string[]; rows: Cell[][]; /** Where each row is, if that is known more exactly. */ sources?: string[]; /** The page's own text, where it has any. */ lines?: string[] }
interface Line { source: string; text: string }

/** A page as document-intelligence's /analyze/read returns it. */
export interface ReadPage {
  number: number;
  text: string | null;
  content: { title: string; details: { label: string; value: string }[]; tables: { title: string; columns: string[]; rows: string[][] }[]; notes: string[] } | null;
}

const clean = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '')).replace(/\s+/g, ' ').trim();
/** Same letters and digits, ignoring case, spaces and punctuation. */
export const plain = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const partyKey = (t: { insurer: string; tpa: string; network: string; hospital: string }): string =>
  [t.insurer, t.tpa, t.network, t.hospital].map(plain).join('|');

/** Rupees as written, in paise. Null if it is not plainly one amount. */
export function paise(value: Cell | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
  const text = clean(value).replace(/^(?:rs\.?|inr|₹)\s*/i, '').replace(/\s*(?:\/-|\/=)$/, '');
  if (!/^(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d{1,2})?$/.test(text)) return null;
  const amount = Math.round(Number(text.replaceAll(',', '')) * 100);
  return amount > 0 ? amount : null;
}

type Role = 'code' | 'name' | 'stay' | 'includes' | 'room' | 'amount' | 'skip';

function role(header: string): Role {
  const h = header.toLowerCase();
  if (/^(s|sl|sr|serial)\b\.?\s*(no|number|#)?\.?$/.test(h) || !h) return 'skip';
  if (/\bcode\b/.test(h)) return 'code';
  if (/exclu|remark|note/.test(h)) return 'skip';
  if (/inclu/.test(h)) return 'includes';
  if (/\b(stay|los)\b/.test(h)) return 'stay';
  if (/categor|\btype\b/.test(h)) return 'name';
  if (/general|semi|twin|shar(ed|ing)|private|single|deluxe|suite|\bicu\b|intensive|day ?care|\bward\b|economy/.test(h)) return 'room';
  if (/\b(rates?|amount|price|charges?|cost|tariff|inr|rs)\b|₹/.test(h)) return 'amount';
  if (/procedure|package|description|item|test|service|particular|treatment|investigation|surgery|name/.test(h)) return 'name';
  return 'skip';
}

/** A header names its columns, so a row that holds an amount is never one. */
const usable = (columns: string[]) => {
  if (columns.some((c) => paise(c) !== null || /invoice|actual/i.test(c))) return false;
  const roles = columns.map(role);
  return roles.includes('name') && (roles.includes('amount') || roles.includes('room'));
};

function ratesFrom(table: Table, warnings: string[]): ReadRate[] {
  const roles = table.columns.map(role);
  const at = (r: Role) => roles.indexOf(r);
  const priced = roles.flatMap((r, i) => (r === 'room' || r === 'amount' ? [i] : []));
  const unsure = roles.filter((r) => r === 'amount').length > 1;
  const section = table.title.replace(/\s*\((?:rs\.?|inr|₹)\)\s*$/i, '') || 'Rates';
  const ignored = table.columns.filter((c, i) => c && roles[i] === 'skip' && !/^(s|sl|sr)\b/i.test(c));
  if (ignored.length) warnings.push(`${table.source}, “${section}”: these columns were not used: ${ignored.join(', ')}.`);

  return table.rows.flatMap((row, index) => {
    const cell = (r: Role) => (at(r) < 0 ? '' : clean(row[at(r)]));
    if (!row.some((v) => clean(v))) return [];
    const unseen = table.lines && !onOneLine(table.lines, cell('name'), priced.map((i) => row[i]!));
    return priced.map((i): ReadRate => {
      const amount = paise(row[i]);
      const written = clean(row[i]);
      const byInvoice = /invoice|actual|\bmrp\b/i.test(written);
      const problem = !cell('name') ? 'The name is missing.'
        : amount === null && !byInvoice ? (written ? `“${written}” is not a clear amount.` : 'The amount is missing.')
          : unsure ? 'There is more than one rate column. Check which one applies.'
            : unseen ? 'This row does not match the text stored in the PDF. Check it.' : null;
      const header = table.columns[i]!;
      return {
        section, code: cell('code'), name: cell('name'), room: roles[i] === 'room' || unsure ? header : '',
        unit: /per day|\/ ?day/i.test(header) ? 'per day' : '',
        amount, amountText: amount === null ? written : '', stay: cell('stay'), includes: cell('includes'), source: table.sources?.[index] ?? table.source, problem,
      };
    });
  });
}

const numbers = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replaceAll(',', '')));

/** The name and all its amounts, in the same order, on one line of the PDF's own text. */
function onOneLine(lines: string[], name: string, amounts: Cell[]): boolean {
  const wanted = amounts.map(paise).filter((a) => a !== null).map((a) => a / 100);
  return lines.some((line) => {
    if (!name || !plain(line).includes(plain(name))) return false;
    let next = 0;
    for (const n of numbers(line)) if (n === wanted[next]) next++;
    return next === wanted.length;
  });
}

/** The same item twice, or one code for two items, cannot both be right. */
export function flagRepeats(rates: ReadRate[]): void {
  const items = new Map<string, ReadRate>();
  const codes = new Map<string, ReadRate>();
  for (const r of rates) {
    const key = [r.section, r.name, r.room].map(plain).join('|');
    const same = items.get(key);
    if (same) for (const x of [same, r]) x.problem ??= 'This item is listed more than once.';
    else items.set(key, r);
    if (!r.code) continue;
    const coded = codes.get(plain(r.code));
    if (coded && plain(coded.name) !== plain(r.name)) for (const x of [coded, r]) x.problem ??= `Code ${r.code} is used for two different items.`;
    else codes.set(plain(r.code), r);
  }
}

export function describeRule(text: string): { kind: string; value: string } {
  const percent = text.match(/\d+(?:\.\d+)?\s*%/)?.[0].replace(/\s/g, '') ?? '';
  const days = text.match(/within\s+(\d+)\s+(?:working\s+)?days/i);
  if (days && /submit|reach|bill|document|claim/i.test(text)) return { kind: 'Submission deadline', value: `${days[1]} days` };
  if (/\bgst\b/i.test(text)) return { kind: 'GST', value: percent };
  if (/\btds\b|deducted at source/i.test(text)) return { kind: 'Tax deducted', value: percent };
  if (/co-?pay/i.test(text)) return { kind: 'Co-pay', value: percent };
  if (/second|two (?:surger|procedure)|multiple (?:surger|procedure)/i.test(text)) return { kind: 'More than one surgery', value: percent };
  if (/discount/i.test(text)) return { kind: 'Discount', value: percent };
  return { kind: 'Other', value: '' };
}

const RULES_HEADING = /^(?:general\s+)?(?:rules|terms|conditions|terms (?:and|&) conditions|notes)\s*:?$/i;

function rulesFrom(lines: Line[]): ReadRule[] {
  const rules: { text: string; source: string }[] = [];
  let inside = false;
  for (const { text, source } of lines) {
    if (RULES_HEADING.test(text)) { inside = true; continue; }
    if (!inside) continue;
    if (/^\(?\d{1,2}[.)]\s/.test(text) || !rules.length) rules.push({ text: text.replace(/^\(?\d{1,2}[.)]\s*/, ''), source });
    else rules[rules.length - 1]!.text += ` ${text}`; // a line that wrapped
  }
  return rules.map((r) => ({ ...describeRule(r.text), ...r }));
}

const LABELS = {
  insurer: /^(?:insurer|insurance company|payer)$/i, tpa: /^(?:tpa|third party administrator|administrator)$/i,
  network: /^(?:network|plan|ppn)$/i, hospital: /^(?:hospital|provider)(?: name)?$/i, reference: /^(?:reference|ref|agreement)(?: no\.?| number)?$/i,
  valid: /^(?:valid|validity|valid from|period|effective)$/i,
};

function assemble(tables: Table[], lines: Line[], warnings: string[]): ReadTariff {
  const found: Partial<Record<keyof typeof LABELS, string>> = {};
  for (const { text } of lines) {
    const [, label, value] = text.match(/^([^:]{2,40}?)\s*:\s*(.+)$/) ?? [];
    if (!label) continue;
    for (const [key, pattern] of Object.entries(LABELS) as [keyof typeof LABELS, RegExp][]) if (pattern.test(label)) found[key] ??= value!;
  }
  const [validFrom = null, validTo = null] = dates(found.valid ?? '');
  for (const t of tables) if (!t.rows.length) warnings.push(`${t.source}: the table “${t.title}” has no rows. Check that nothing is missing.`);
  const rates = tables.flatMap((t) => ratesFrom(t, warnings));
  flagRepeats(rates);
  const rules = rulesFrom(lines);
  if (!rules.length) warnings.push('No rules were found. Add discounts, GST and deadlines if the agreement has them.');
  return {
    insurer: found.insurer ?? '', tpa: found.tpa ?? '', network: found.network ?? '', hospital: found.hospital ?? '', reference: found.reference ?? '',
    validFrom, validTo, rates, rules, warnings,
  };
}

export function fromSheets(sheets: { sheet: string; data: Cell[][] }[]): ReadTariff {
  const tables: Table[] = [];
  const lines: Line[] = [];
  const warnings: string[] = [];
  for (const { sheet, data } of sheets) {
    let table: Table | null = null;
    let title = '';
    data.forEach((row, index) => {
      const cells = row.map(clean);
      const filled = cells.filter(Boolean);
      const source = `${sheet}, row ${index + 1}`;
      if (!filled.length) { table = null; return; }
      if (filled.length > 1 && usable(cells)) {
        table = { source: sheet, title: title || sheet, columns: cells, rows: [], sources: [] };
        tables.push(table);
      } else if (filled.length === 1 && cells[0]) {
        table = null;
        if (!/:\s*\S/.test(cells[0])) title = cells[0]; // "Valid: ..." is a detail, not a title
        lines.push({ source, text: cells[0] });
      } else if (table) {
        table.rows.push(row);
        table.sources!.push(source);
      }
      else if (filled.length === 2) lines.push({ source, text: `${filled[0]!.replace(/:$/, '')}: ${filled[1]}` });
      else warnings.push(`${source} was not understood: ${filled.join(' | ').slice(0, 120)}`);
    });
  }
  return assemble(tables, lines, warnings);
}

export function fromPages(pages: ReadPage[]): ReadTariff {
  const tables: Table[] = [];
  const lines: Line[] = [];
  const warnings: string[] = [];
  let last: string[] | null = null;
  for (const { number, content, text } of pages) {
    const source = `Page ${number}`;
    const own = text?.split('\n').map(clean).filter(Boolean);
    if (!content) { warnings.push(`${source} could not be read. Add its rates by hand.`); continue; }
    if (!own) warnings.push(`${source} is a scan, so its amounts could not be double-checked. Compare each one with the original.`);

    for (const t of content.tables) {
      let { columns, rows } = t;
      // A table that runs on to a new page often has no header there.
      if (!usable(columns) && last && last.length === columns.length && columns.some((c) => paise(c) !== null)) {
        rows = [columns, ...rows];
        columns = last;
      }
      if (usable(columns)) {
        last = columns;
        tables.push({ source, title: t.title, columns, rows, lines: own });
      } else if (rows.some((r) => r.some((c) => paise(c) !== null))) {
        warnings.push(`${source}: a table${t.title ? ` called “${t.title}”` : ''} has no clear rate column and was not used.`);
      }
    }
    const body = own ?? [...content.details.map((d) => `${d.label}: ${d.value}`), ...(content.notes.length ? ['Rules', ...content.notes] : [])];
    lines.push(...body.map((line) => ({ source, text: line })));
  }

  const result = assemble(tables, lines.filter((l) => !/\bpage \d+\b/i.test(l.text)), warnings);
  // The other direction: a priced line in the PDF that no rate came from.
  const used = pages.map(({ number }) => result.rates.filter((r) => r.source === `Page ${number}`).map((r) => plain(r.name)));
  const missed = pages.flatMap(({ number, text }, i) => (text ?? '').split('\n').map(clean)
    .filter((l) => /(?:\d,\d{3}|\b\d{3,6})(?:\.\d{1,2})?\b/.test(l) && !/\bpage \d+\b|^\(?\d{1,2}[.)]\s|:/i.test(l) && !dates(l).length)
    .filter((l) => !used[i]!.some((name) => name && plain(l).includes(name)) && !result.rules.some((r) => r.text.includes(l)))
    .map((l) => `Page ${number}: this line may have been missed: “${l.slice(0, 120)}”`));
  result.warnings.push(...missed.slice(0, 20));
  if (missed.length > 20) result.warnings.push(`${missed.length - 20} more lines may have been missed.`);
  return result;
}
