import { dates } from './read-dates.ts';
import type { Analysis, BillLine, ClaimAmounts, Deduction, Segment } from './types.ts';

/** What the hospital enters for a claim, worked out from the claim letter. All amounts are in paise. */
export interface ClaimRow {
  key: 'bill' | 'nonMedical' | 'admissible' | 'providerDiscount' | 'mouDiscount' | 'copay' | 'difference' | 'patientPaid' | 'final';
  label: string;
  /** Null where no page gives it. It then counts as nothing in the sums. */
  amount: number | null;
  note?: string;
  pages: number[];
}
export interface ClaimCheck { ok: boolean; text: string; pages: number[] }
export interface Claim { number: string | null; patient: string | null; admitted: string | null; discharged: string | null; rows: ClaimRow[]; checks: ClaimCheck[] }

/** Everything a claim's files say, before a person has looked at it. */
export interface ClaimReading {
  number: string | null; patient: string | null; admitted: string | null; discharged: string | null;
  room: string | null; reference: string | null; paidOn: string | null;
  amounts: ClaimAmounts; lines: BillLine[]; deductions: Deduction[]; checks: ClaimCheck[];
  /** Every printed amount with its label, for those no rule here recognises. */
  facts: { label: string; value: string; page: number }[];
}
/** Which file a page came from, where the person said so. */
export type Slot = (page: number) => 'bill' | 'letter' | undefined;

type Kind = 'settlement' | 'cover' | 'approval' | 'bill' | 'form' | 'discharge' | 'lab';
interface Fact { kind: Kind; page: number; label: string; value: string }
interface Found<T> { kind: Kind; page: number; value: T }

const NAMES: Record<Kind, string> = {
  settlement: 'settlement letter',  cover: 'cover letter', approval: 'approval letter', bill: 'bill', form: 'claim form', discharge: 'discharge summary', lab: 'lab report',
};
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const words = (s: string) => s.replace(/\s+/g, ' ').trim();
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** One amount, such as "66279/-" or "Rs. 57,994.00". Unlike a tariff's rate, it may be 0. */
export function amountOf(text: string): number | null {
  const [, digits] = words(text).match(/^(?:rs\.?|inr|₹)?\s*(\d+(?:\.\d{1,2})?|\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?)\s*(?:\/[-=]|only)?$/i) ?? [];
  return digits === undefined ? null : Math.round(Number(digits.replaceAll(',', '')) * 100);
}

/** Judged page by page: a letter and the form behind it are sometimes taken for one document. */
function kindOf(segment: Segment, page: number, slot?: 'bill' | 'letter'): Kind | null {
  const content = segment.content;
  const tables = content?.tables.filter((t) => t.page === page) ?? [];
  const columns = tables.flatMap((t) => t.columns).join(' ');
  const labels = content?.details.filter((d) => d.page === page).map((d) => d.label).join(' ') ?? '';
  const notes = content?.notes.filter((n) => n.page === page).map((n) => n.text) ?? [];
  const heading = [page === segment.pages[0] ? segment.title : '', ...tables.map((t) => t.title), ...notes.map((n) => n.slice(0, 60))].join(' ');
  if (segment.type === 'settlement_letter') return 'settlement';
  if (/claimed\s+amount/i.test(columns)) return /settle|\butr\b|\btds\b|\bneft\b/i.test(`${heading} ${columns} ${labels}`) ? 'settlement' : 'cover';
  if (slot === 'letter' && /settlement|payment advice|remittance/i.test(heading)) return 'settlement';
  if (segment.type === 'approval_letter') return 'approval';
  if (segment.type === 'hospital_bill') return 'bill';
  if (segment.type === 'discharge_summary') return 'discharge';
  if (segment.type === 'lab_report') return 'lab';
  if (/claim\s+form/i.test(heading) || /claimed amount/i.test(labels)) return slot === 'letter' && !/claim\s+form/i.test(heading) ? 'settlement' : 'form';
  if (slot === 'letter') return 'settlement';
  return slot === 'bill' && tables.some((t) => itemColumns(t.columns)) ? 'bill' : null;
}

/** Every label with its value, wherever the page puts it: a list, a column, or two cells side by side. */
function factsOf(segment: Segment, kinds: Map<number, Kind>): Fact[] {
  const { details = [], tables = [] } = segment.content ?? {};
  const facts: Fact[] = [];
  const add = (page: number, label: string, value: string) => {
    const kind = kinds.get(page);
    if (kind && label && value) facts.push({ kind, page, label: words(label), value: words(value) });
  };
  for (const d of details) add(d.page, d.label, d.value);
  for (const t of tables) {
    for (const row of t.rows) {
      if (t.rows.length === 1) row.forEach((cell, i) => add(t.page, t.columns[i] ?? '', cell));
      const filled = row.filter(Boolean);
      if (filled.length === 2) add(t.page, filled[0]!, filled[1]!);
    }
    const [label, value, ...more] = t.columns.filter(Boolean); // a list of labels and values whose first line was taken for the header
    if (label && value && !more.length) add(t.page, label, value);
  }
  return facts;
}

const LABEL = {
  bill: /^(?:total |final |gross |net )?(?:hospital )?bill(?:ed)? (?:amount|total)|^grand total$|^total amount$|^net amount(?: \(incl\.? ?tax\))?$/i,
  nonMedical: /non[- ]?medical|non[- ]?(?:admissible|payable)|inadmissible/i,
  mouDiscount: /\b(?:mou|ppn|network|tariff)\b.*discount/i,
  providerDiscount: /(?:hospital|provider) discount|^discount(?: amount)?$/i,
  copay: /\bco-?pay(?:ment)?\b/i,
  settled: /\b(?:settled|settlement) (?:amount|amt)|^amount settled/i,
  approved: /(?:authori[sz]ed|approved|sanctioned) (?:amount|amt)|^amount (?:approved|sanctioned)/i,
  tds: /\btds\b|tax deducted|income tax/i,
  paid: /^(?:net )?(?:amount )?(?:paid|transferred|credited)(?: amount)?$|^net (?:amount )?(?:paid|payment|transferred)|^(?:utr|neft|rtgs|payment) (?:amount|amt)/i,
  reference: /\butr\b|(?:neft|rtgs|payment|transaction) (?:ref|no\b|number|id)/i,
  paidOn: /^(?:payment|settlement|transfer|transaction|utr|neft) date$|^date of (?:payment|settlement|transfer)$|^paid on$/i,
  room: /room (?:category|type|class)|^(?:dis\.? )?category$|bed (?:category|type)|^ward(?: ?\/ ?bed)?$/i,
  claimed: /claimed amount|amount to be received/i,
  patientPaid: /patient paid|^amount received|to be paid by (?:the )?(?:insured|patient)/i,
  otherCuts: /other deductions|policy excess|^deductibles?\b|deductible amount|usual customary|excess of defined|intimation deductible/i,
  claimNumber: /^(?:claim|pre-?auth(?:ori[sz]ation)?) (?:no\.?|number|id)$/i,
  ipNumber: /^i\.?p\.?\s*(?:no\.?|number|registration number)$/i,
  patient: /^(?:patient(?:'s)? name\d*|name|name of the patient)$/i,
  admitted: /date of admission|^d\.?\s?o\.?\s?a\.?$|^admission date$/i,
  discharged: /date of discharge|^d\.?\s?o\.?\s?d\.?$|^discharge date$/i,
};
type Label = keyof typeof LABEL;

const ATTACHMENTS: [RegExp, Kind][] = [
  [/\bpa letter|approval letter|authori[sz]ation letter/i, 'approval'], [/final bill|main bill/i, 'bill'], [/discharge summary/i, 'discharge'], [/investigation|lab report/i, 'lab'],
];
/** Lines that sum up a bill, which are not items on it. */
const CLOSING = /\btotal\b|^(?:net|gross|payable|paid|balance|bill) ?(?:amount|bill)?\b|amount (?:received|to be received|payable|paid|due)|^(?:advance|deposit|refund|round)/i;
/** Where a table of charges keeps the item and its amount; null if it is not such a table. */
function itemColumns(columns: string[]): { name: number; amount: number; quantity: number } | null {
  const name = columns.findIndex((c) => /particular|description|item|service|charge(?:s)? head/i.test(c));
  const amount = columns.findLastIndex((c) => /\bamount|\bamt\b|\btotal\b/i.test(c));
  return name < 0 || amount < 0 || name === amount ? null : { name, amount, quantity: columns.findIndex((c) => /^(?:nos?\.?|qty\.?|quantity|units?|days|no\.? of (?:units|days))$/i.test(c.trim())) };
}

type PrintedLine = BillLine & { page: number };

/** The items charged on the bill, without its subtotals and closing lines. */
function billLines(tables: { page: number; columns: string[]; rows: string[][] }[], bill: number | null): PrintedLine[] {
  let last: string[] | null = null;
  const groups = tables.map((t): PrintedLine[] => {
    let { columns, rows } = t;
    // A table that runs on to a new page often has no header there.
    if (!itemColumns(columns) && last?.length === columns.length && columns.some((c) => amountOf(c) !== null)) { rows = [columns, ...rows]; columns = last; }
    const at = itemColumns(columns);
    if (!at) return [];
    last = columns;
    return rows.flatMap((r) => {
      const amount = amountOf(r[at.amount] ?? '');
      const name = r[at.name] ?? '';
      if (!name || amount === null || r.some((c) => CLOSING.test(c))) return [];
      const quantity = at.quantity < 0 ? NaN : Number(r[at.quantity]);
      return [{ id: '', page: t.page, name: words(name), quantity: quantity > 0 ? quantity : null, amount }];
    });
  }).filter((g) => g.length);
  // Many bills have a summary and then the same charges in detail. Use the fuller part that comes to the total.
  const sum = (lines: PrintedLine[]) => lines.reduce((total, l) => total + l.amount, 0);
  let best = groups.flat();
  if (bill !== null && sum(best) !== bill) {
    const runs = groups.flatMap((_, from) => groups.slice(from).map((_, n) => groups.slice(from, from + n + 1).flat())).filter((run) => sum(run) === bill);
    best = runs.sort((a, b) => b.length - a.length)[0] ?? best;
  }
  return best.map((l, i) => ({ ...l, id: `l${i + 1}` }));
}

/** What the payer took off line by line, where the letter has such a table. */
function deductionsFrom(tables: { page: number; columns: string[]; rows: string[][] }[]): Deduction[] {
  return tables.flatMap((t) => {
    const amount = t.columns.findIndex((c) => /deduct|disallow|not payable|non[- ]?payable/i.test(c) && !/reason|remark/i.test(c));
    const name = t.columns.findIndex((c, i) => i !== amount && /particular|description|item|service|head|detail/i.test(c));
    const reason = t.columns.findIndex((c) => /reason|remark/i.test(c));
    if (amount < 0 || name < 0) return [];
    return t.rows.flatMap((r) => {
      const value = amountOf(r[amount] ?? '');
      return !r[name] || !value || r.some((c) => CLOSING.test(c)) ? [] : [{ name: words(r[name]!), amount: value, reason: reason < 0 ? '' : words(r[reason] ?? ''), page: t.page }];
    });
  });
}

const ticked = (cell: string) => /^(?:[√✓✔☑✅]|\[?x\]?|v|y|yes|ticked)$/i.test(cell.trim());
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '');
const the = (kinds: Kind[]) => list([...new Set(kinds)].map((k) => `the ${NAMES[k]}`));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const showDate = (iso: string) => new Date(dayMs(iso)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Null unless the file holds a claim: a hospital's bill total together with what was approved or claimed. */
export const claimFrom = (analysis: Pick<Analysis, 'segments'>): Claim | null => read(analysis).claim;
export const readClaim = (analysis: Pick<Analysis, 'segments'>, slot: Slot): ClaimReading => read(analysis, slot).reading;

/** Handwriting is misread too often to fill in a value, so the claim form can only ask for a check. */
function read({ segments }: Pick<Analysis, 'segments'>, slot?: Slot): { claim: Claim | null; reading: ClaimReading } {
  const kinds = new Map<number, Kind>();
  for (const s of segments) for (let p = s.pages[0]; p <= s.pages[1]; p++) { const kind = kindOf(s, p, slot?.(p)); if (kind) kinds.set(p, kind); }
  const facts = segments.flatMap((s) => factsOf(s, kinds));
  const notes = segments.flatMap((s) => (s.content?.notes ?? []).flatMap((n) => (kinds.has(n.page) ? [{ page: n.page, kind: kinds.get(n.page)!, text: words(n.text) }] : [])));

  const find = <T>(label: Label, read: (value: string) => T | null, order: Kind[]): Found<T>[] =>
    order.flatMap((kind) => facts.filter((f) => f.kind === kind && LABEL[label].test(f.label)).flatMap((f) => {
      const value = read(f.value);
      return value === null ? [] : [{ kind, page: f.page, value }];
    }));
  const text = (value: string) => value || null;
  const date = (value: string) => dates(value)[0] ?? null;
  const pagesOf = (found: { page: number }[]) => [...new Set(found.map((f) => f.page))].sort((a, b) => a - b);

  const bills = find('bill', amountOf, ['bill', 'settlement', 'approval', 'cover']);
  const approved = [...find('settled', amountOf, ['settlement']), ...find('approved', amountOf, ['settlement', 'approval', 'cover'])];
  const claimed = find('claimed', amountOf, ['cover', 'bill']);
  const paid = find('paid', amountOf, ['settlement']);
  const tds = find('tds', amountOf, ['settlement']);
  const checks: ClaimCheck[] = [];
  const check = (ok: boolean, message: string, pages: number[]) => checks.push({ ok, text: message, pages });
  /** Printed values that ought to be the same on every page that has them. */
  const same = <T>(what: string, found: Found<T>[], show: (v: T) => string, key: (v: T) => unknown = (v) => v) => {
    const groups = Map.groupBy(found, (f) => key(f.value));
    if (groups.size > 1) check(false, `${what} differs: ${[...groups.values()].map((g) => `${show(g[0]!.value)} on ${the(g.map((f) => f.kind))}`).join(', ')}.`, pagesOf(found));
    else if (new Set(found.map((f) => f.kind)).size > 1) check(true, `${what} is the same on ${the(found.map((f) => f.kind))}: ${show(found[0]!.value)}.`, pagesOf(found));
  };

  same('The bill total', bills, rupees);
  same('The approved amount', approved, rupees);
  const bill = bills[0]?.value ?? null;

  const tablesOf = (kind: Kind) => segments.flatMap((s) => s.content?.tables ?? []).filter((t) => kinds.get(t.page) === kind);
  const lines = billLines(tablesOf('bill'), bill);
  if (lines.length && bill !== null) {
    const sum = lines.reduce((total, l) => total + l.amount, 0);
    check(sum === bill, sum === bill ? `The ${lines.length} lines of the bill add up to its total.` : `The lines read from the bill add up to ${rupees(sum)}, not ${rupees(bill)}. A line may be missing, or the total is wrong.`, pagesOf(lines));
  }

  const first = (label: Label, order: Kind[]) => {
    const found = find(label, amountOf, order);
    if (found.length) same(({ nonMedical: 'The non-medical amount', copay: 'The co-pay', providerDiscount: 'The provider discount', mouDiscount: 'The MOU discount' } as Record<string, string>)[label]!, found, rupees);
    return { amount: found[0]?.value ?? null, pages: pagesOf(found) };
  };
  const nonMedical = first('nonMedical', ['settlement', 'bill', 'approval', 'cover']);
  const providerDiscount = first('providerDiscount', ['settlement', 'approval', 'bill', 'cover']);
  const mouDiscount = first('mouDiscount', ['settlement', 'approval', 'bill', 'cover']);
  const copay = first('copay', ['settlement', 'approval', 'cover', 'bill']);

  // "Rs. 8285 deducted as 12.5% or maximum up to Rs.12500 copay"
  for (const n of notes.filter((x) => x.kind === 'approval' && copay.amount && bill !== null)) {
    const [, percent, cap] = n.text.match(/(\d+(?:\.\d+)?)\s*%(?:[^%]{0,30}?max[^%]{0,20}?(?:rs\.?|inr|₹)\s*([\d,]+))?[^%]{0,20}co-?pay/i) ?? [];
    if (!percent) continue;
    const limit = cap ? amountOf(cap) ?? Infinity : Infinity;
    const right = Math.min(limit, (bill! * Number(percent)) / 100);
    const rule = `${percent}% of the bill${cap ? `, at most ${rupees(limit)}` : ''}`;
    const ok = Math.abs(right - copay.amount!) <= 100; // rounded to a rupee
    check(ok, ok ? `The co-pay of ${rupees(copay.amount!)} follows its rule: ${rule}.` : `The co-pay is ${rupees(copay.amount!)}, but its rule gives ${rupees(Math.round(right / 100) * 100)}: ${rule}.`, [n.page, ...copay.pages]);
    break;
  }

  const patients = find('patientPaid', amountOf, ['bill', 'cover', 'approval', 'settlement']);
  same('What the patient pays', patients, rupees);
  const patientPaid = patients[0]?.value ?? null;
  const amounts: ClaimAmounts = {
    bill, nonMedical: nonMedical.amount, providerDiscount: providerDiscount.amount, mouDiscount: mouDiscount.amount, copay: copay.amount, patientPaid,
    approved: approved[0]?.value ?? null, tds: tds[0]?.value ?? null, paid: paid[0]?.value ?? null,
  };
  const { admissible, expected, difference, final } = billing(amounts);
  const pay = amounts.approved;
  if (difference && !slot) { // with a review, the person sees it change as they correct the amounts
    const cuts = facts.filter((f) => f.kind === 'approval' && LABEL.otherCuts.test(f.label) && amountOf(f.value));
    const listed = cuts.length ? ` The letter lists ${list(cuts.map((f) => `${f.label.replace(/\s*\(.*$/, '')} ${rupees(amountOf(f.value)!)}`))}.` : ' The letter gives no reason in its summary.';
    check(false, difference > 0 ? `${rupees(difference)} was not approved, on top of the deductions listed here.${listed}` : `The approval is ${rupees(-difference)} more than the bill after its deductions.`, pagesOf([...approved, ...bills]));
  }

  const share = (copay.amount ?? 0) + (nonMedical.amount ?? 0);
  const counted = patientPaid !== null && patientPaid === share;
  if (patientPaid !== null && !counted) check(false, `The patient paid ${rupees(patientPaid)}, but the co-pay and non-medical amounts come to ${rupees(share)}.`, pagesOf(patients));

  const claims = [...claimed, ...(pay === null ? [] : [approved[0]!])];
  same('The amount claimed', claims, rupees);
  const byHand = find('claimed', amountOf, ['form']);
  const claim = claimed[0]?.value ?? pay;
  for (const h of byHand) if (claim !== null && h.value !== claim) check(false, `The claim form says ${rupees(h.value)}, but ${rupees(claim)} is being claimed. It is handwritten, so look at the page.`, [h.page, ...pagesOf(claimed)]);

  const PRINTED: Kind[] = ['settlement', 'approval', 'cover', 'bill', 'discharge'];
  const numbers = find('claimNumber', text, PRINTED);
  same('The claim number', numbers, (v) => v, plain);
  same('The IP number', find('ipNumber', text, PRINTED), (v) => v, plain);
  const admitted = find('admitted', date, PRINTED);
  const discharged = find('discharged', date, ['discharge', 'bill', 'approval', 'cover', 'settlement']);
  same('The admission date', admitted, showDate);
  same('The discharge date', discharged, showDate);
  const patientNames = find('patient', (v) => words(v.replace(/^(?:mr|mrs|ms|miss|master|dr|smt|shri)\b\.?\s*/i, '')) || null, PRINTED);
  same('The patient’s name', patientNames, (v) => `“${v}”`, plain);

  const letterDate = facts.filter((f) => f.kind === 'cover' && /^date\W*$/i.test(f.label)).map((f) => ({ page: f.page, value: date(f.value) })).find((f) => f.value);
  const deadline = notes.flatMap((n) => { const days = n.text.match(/submitted\b.{0,40}?within (\d+) days (?:from|of) (?:the )?(?:date of )?discharge/i)?.[1]; return n.kind === 'approval' && days ? [{ page: n.page, days: Number(days) }] : []; })[0];
  if (letterDate && deadline && discharged.length) {
    const taken = Math.round((dayMs(letterDate.value!) - dayMs(discharged[0]!.value)) / 86_400_000);
    check(taken <= deadline.days, `The cover letter is dated ${taken} days after discharge. The payer asks for the documents within ${deadline.days} days${taken > deadline.days ? ', so give a delay reason' : ''}.`, [letterDate.page, deadline.page]);
  }

  // The hospital's checklist against the pages that are really here.
  const present = new Set(kinds.values());
  const checklist = segments.flatMap((s) => s.content?.tables ?? []).filter((t) => kinds.get(t.page) === 'cover')
    .flatMap((t) => t.rows.filter((r) => r.length >= 2).map((r) => ({ page: t.page, name: r[0]!, on: r.slice(1).some(ticked) })));
  for (const item of checklist.filter((c) => c.on)) {
    const kind = ATTACHMENTS.find(([pattern]) => pattern.test(item.name))?.[1];
    if (kind && !present.has(kind)) check(false, `“${item.name}” is ticked, but no such page was found in this file.`, [item.page]);
  }
  const implant = lines.find((l) => /implant|\bmesh\b|\bstent|prosthe/i.test(l.name));
  const papers = checklist.filter((c) => /implant/i.test(c.name));
  if (implant && papers.length && !papers.some((c) => c.on)) check(false, `The bill charges for “${implant.name}”, but no implant sticker or invoice is ticked.`, [implant.page, papers[0]!.page]);

  const sorted = checks.map((c) => ({ ...c, text: capital(c.text), pages: [...new Set(c.pages)].sort((a, b) => a - b) })).sort((a, b) => Number(a.ok) - Number(b.ok));
  const about = { number: numbers[0]?.value ?? null, patient: patientNames[0]?.value ?? null, admitted: admitted[0]?.value ?? null, discharged: discharged[0]?.value ?? null };
  const reading: ClaimReading = {
    ...about, amounts, lines, checks: sorted, deductions: deductionsFrom(tablesOf('settlement')),
    room: find('room', text, ['bill', 'approval', 'settlement'])[0]?.value ?? null,
    reference: find('reference', text, ['settlement'])[0]?.value ?? null, paidOn: find('paidOn', date, ['settlement'])[0]?.value ?? null,
    facts: facts.filter((f) => f.kind !== 'form' && amountOf(f.value) !== null).map(({ label, value, page }) => ({ label, value, page })),
  };
  if (bill === null || !(approved.length || claimed.length)) return { claim: null, reading };

  const listed = (key: ClaimRow['key'], label: string, v: { amount: number | null; pages: number[] }): ClaimRow => ({ key, label, ...v, ...(v.amount === null ? { note: 'Not mentioned in the letter' } : {}) });
  const rows: ClaimRow[] = [
    { key: 'bill', label: 'Total bill amount', amount: bill, pages: pagesOf(bills) },
    listed('nonMedical', 'Total non-medical (non-admissible) amount', nonMedical),
    { key: 'admissible', label: 'Total admissible amount', amount: admissible, note: 'Bill less non-medical', pages: [] },
    listed('providerDiscount', 'Provider discount amount', providerDiscount),
    listed('mouDiscount', 'MOU discount amount', mouDiscount),
    listed('copay', 'Co-pay amount', copay),
    { key: 'difference', label: 'Difference of approval amount', amount: difference, note: difference === null ? 'No approved amount was found' : 'What the payer did not approve beyond the lines above', pages: pagesOf(approved) },
    { key: 'patientPaid', label: 'Patient paid amount', amount: patientPaid, pages: pagesOf(patients), ...(patientPaid === null ? { note: 'Not mentioned in the letter' } : counted && patientPaid ? { note: `Same money as the co-pay${nonMedical.amount ? ' and non-medical amount' : ''}: subtract it only once` } : {}) },
    { key: 'final', label: 'Final claimed amount', amount: final, pages: pagesOf(claims) },
  ];
  return { claim: { ...about, rows, checks: sorted }, reading };
}

/** The sums on the hospital's billing screen. A missing amount counts as nothing. */
export function billing(a: ClaimAmounts) {
  if (a.bill === null) return { admissible: null, expected: null, difference: null, final: null };
  const admissible = a.bill - (a.nonMedical ?? 0);
  const expected = admissible - (a.providerDiscount ?? 0) - (a.mouDiscount ?? 0) - (a.copay ?? 0);
  return { admissible, expected, difference: a.approved === null ? null : expected - a.approved, final: a.approved ?? expected };
}
