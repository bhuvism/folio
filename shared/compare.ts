import { billing, rupees } from './claim.ts';
import type { CheckedLine, ClaimMatches, ClaimResult, ClaimReview, ClaimTariff, ItemMatch, LineChoice, Rate, Rule } from './types.ts';

/** Same letters and digits, ignoring case, spaces and punctuation. */
export const plain = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const NON_MEDICAL = /non[- ]?(?:medical|payable)|inadmissible|not covered/i;
/** Bills are rounded to a rupee. */
const TOLERANCE = 100;
const percentOf = (text: string) => Number(text.match(/\d+(?:\.\d+)?/)?.[0] ?? NaN);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isPackage = (r: Pick<Rate, 'stay' | 'includes'>) => Boolean(r.stay || r.includes);
/** "Nursing day 1" and "Nursing day 2" are the same charge. */
const wording = (s: string) => plain(s).replace(/\p{N}/gu, '');
const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(' and ');
const nights = (review: Pick<ClaimReview, 'admitted' | 'discharged'>) => Math.round((Date.parse(review.discharged) - Date.parse(review.admitted)) / 86_400_000);

/** Bill lines whose wording is exactly an item of the tariff need no judgement. */
export function exactMatches(review: Pick<ClaimReview, 'lines'>, rates: Rate[]): Record<string, ItemMatch> {
  const items = Map.groupBy(rates, (r) => plain(r.name));
  return Object.fromEntries(review.lines.flatMap((l) => {
    const sections = new Set(items.get(plain(l.name))?.map((r) => r.section));
    const rate = items.get(plain(l.name))?.[0];
    return rate && sections.size === 1 ? [[l.id, { section: rate.section, name: rate.name, covered: false, sure: true }]] : [];
  }));
}

/**
 * The claim against the agreed rates. Only the choice of the item came from a
 * model; every amount is worked out here, and what is unclear stays open.
 */
export function compare(review: ClaimReview, tariff: { rates: Rate[]; rules: Rule[] }, matches: ClaimMatches, choices: Record<string, LineChoice>): ClaimResult {
  const { amounts } = review;
  const byId = new Map(tariff.rates.map((r) => [r.id, r]));
  const notes: string[] = [];

  /** The item's rate for this patient's room; undefined where the tariff has none. */
  const rateFor = (m: Pick<ItemMatch, 'section' | 'name'>): { rate?: Rate; options: Rate[] } => {
    const options = tariff.rates.filter((r) => r.section === m.section && r.name === m.name);
    return { options, rate: options.length === 1 && !options[0]!.room ? options[0] : options.find((r) => r.room && r.room === review.room) };
  };
  const suggested = new Map(review.lines.map((l) => {
    const match = matches.lines[l.id];
    return [l.id, match ? { match, ...rateFor(match) } : undefined];
  }));
  const packageOf = (id: string): Rate | undefined => {
    const choice = choices[id];
    const s = suggested.get(id);
    const rate = choice ? byId.get(choice) : s?.match.sure ? s.rate : undefined;
    return rate && isPackage(rate) ? rate : undefined;
  };
  const packages = review.lines.flatMap((l) => { const rate = packageOf(l.id); return rate ? [{ id: l.id, rate }] : []; });

  /** The rate that a line would be compared with, sure or not, unless it is settled in another way. */
  const rateOf = (id: string): Rate | undefined => {
    const choice = choices[id];
    const s = suggested.get(id);
    if (choice) return byId.get(choice.replace(/^one:/, ''));
    return s && !s.match.covered && !s.match.also?.length ? s.rate : undefined;
  };
  // "Room rent" and "Nursing" can both be "Room rent incl. nursing", which is paid once.
  const shared = new Map<string, { rate: Rate; ids: string[]; one: boolean }>();
  for (const same of Map.groupBy(review.lines.filter((l) => rateOf(l.id)), (l) => rateOf(l.id)!.id).values()) {
    const rate = rateOf(same[0]!.id)!;
    if (same.length < 2 || rate.amount === null || isPackage(rate) || new Set(same.map((l) => wording(l.name))).size < 2) continue;
    const one = same.some((l) => choices[l.id]?.startsWith('one:'));
    if (!one && !/day/i.test(rate.unit) && !same.some((l) => suggested.get(l.id)?.match.part)) continue;
    const ids = same.map((l) => l.id);
    for (const id of ids) shared.set(id, { rate, ids, one });
  }
  /** What each part of a combined charge adds to it, by the part's section. */
  const parts = new Map<string, { section: string; agreed: number }[]>();

  const lines = review.lines.map((l): CheckedLine => {
    const choice = choices[l.id];
    const deducted = review.deductions.find((d) => plain(d.name) === plain(l.name)) ?? null;
    const base = { ...l, rate: null, agreed: null, payable: null, discount: 0, note: '', chosen: Boolean(choice), deducted, excess: 0 };
    const s = suggested.get(l.id);
    const shown = s?.rate ?? s?.options[0] ?? null;

    if (choice === 'billed') return { ...base, status: 'billed', payable: l.amount, note: 'No agreed rate, so the amount is taken as billed.' };
    if (choice === 'covered') return { ...base, status: 'covered', rate: s?.rate ?? null, agreed: 0, payable: 0, note: 'Part of the package, so nothing is due for it.' };
    if (s?.match.also?.length && !s.match.covered && (!choice || choice === 'sum')) return combined(l, base, s.match);
    const group = shared.get(l.id);
    if (group) {
      const shares = group.ids;
      if (group.one) return { ...base, rate: group.rate, shares, chosen: true, status: 'match' }; // priced below, together
      return { ...base, rate: group.rate, shares, status: 'unsure', note: `${quoted(review.lines.filter((x) => shares.includes(x.id)).map((x) => x.name))} point to the same agreed rate. Is it one rate for all of them, or does each have it in full?` };
    }
    const picked = choice ? byId.get(choice.replace(/^(?:one|own):/, '')) : undefined;
    if (!picked) {
      // It is already in the non-medical total, so with or without a rate the result is the same.
      if (!s?.rate && !s?.match.covered && amounts.nonMedical && deducted && NON_MEDICAL.test(deducted.reason) && deducted.amount === l.amount) {
        return { ...base, status: 'billed', payable: l.amount, note: 'Not in the tariff. The payer deducted all of it as non-medical, which is counted above.' };
      }
      if (!s) return { ...base, status: 'none', note: 'The tariff has no rate for this.' };
      if (s.match.covered && !packageOf(l.id)) {
        if (!s.match.sure || !packages.length) return { ...base, status: 'unsure', rate: shown, note: 'This may be part of a package. Please decide.' };
        return covered(l, base, s.rate);
      }
      if (!s.match.name) return { ...base, status: s.match.sure ? 'none' : 'unsure', note: s.match.sure ? 'The tariff has no rate for this.' : 'No rate clearly fits. Please choose one, or take the amount as billed.' };
      if (!s.rate) return { ...base, status: 'unsure', rate: shown, note: review.room ? `The tariff has this item, but not for “${review.room}”.` : 'Its rate depends on the room. Choose the room in the review.' };
      if (!s.match.sure) return { ...base, status: 'unsure', rate: s.rate, note: 'This may be the right rate. Please confirm it.' };
    }
    const rate = picked ?? s!.rate!;
    if (rate.amount === null) return { ...base, status: 'invoice', rate, note: `Agreed as “${rate.amountText}”. Compare it with the invoice, then take the amount as billed.` };
    return priced(l, base, rate, rate.amount * (l.quantity ?? 1));
  });

  // Lines under one rate: their total is compared with it. What is too much comes off where the payer took it, then off the last line.
  for (const { rate, ids } of new Set([...shared.values()].filter((g) => g.one))) {
    const own = lines.filter((l) => ids.includes(l.id));
    const days = Math.max(...own.map((l) => l.quantity ?? 1));
    const agreed = Math.round(rate.amount! * days);
    const billed = own.reduce((sum, l) => sum + l.amount, 0);
    let over = billed - agreed <= TOLERANCE ? 0 : billed - agreed;
    const note = `Together ${rupees(billed)} for ${quoted(own.map((l) => l.name))}, which have one agreed rate: ${rupees(agreed)}.`;
    const cuts = new Map<string, number>();
    const cut = (l: CheckedLine, most: number) => { const c = Math.min(over, most); cuts.set(l.id, (cuts.get(l.id) ?? 0) + c); over -= c; };
    for (const l of own) if (l.deducted && !NON_MEDICAL.test(l.deducted.reason)) cut(l, Math.min(l.deducted.amount, l.amount));
    for (const l of [...own].reverse()) cut(l, l.amount - (cuts.get(l.id) ?? 0));
    for (const l of own) {
      const payable = l.amount - cuts.get(l.id)!;
      Object.assign(l, { agreed: payable, payable, status: payable < l.amount ? 'above' : 'match', note });
    }
  }

  /** One line for several agreed items: it is compared with their sum, once a person has confirmed it. */
  function combined(l: ClaimReview['lines'][number], base: Omit<CheckedLine, 'status'>, match: ItemMatch): CheckedLine {
    const found = [match, ...match.also!].map((m) => ({ name: m.name, rate: rateFor(m).rate }));
    const names = found.map((f) => f.name);
    const amounts = found.map((f) => (f.rate?.amount == null ? null : Math.round(f.rate.amount * (l.quantity ?? 1))));
    const known = amounts.every((a) => a !== null) && !found.some((f) => isPackage(f.rate!));
    const agreed = known ? amounts.reduce<number>((sum, a) => sum + a!, 0) : null;
    const line = { ...base, combines: { names, agreed } };
    const sum = found.map((f, i) => `${f.name}${amounts[i] === null ? '' : ` ${rupees(amounts[i]!)}`}`).join(' + ');
    if (agreed === null) return { ...line, status: 'unsure', note: `This seems to combine ${sum}, but they cannot be added up: not every one has a plain rate for this patient. Please decide.` };
    if (!base.chosen) return { ...line, status: 'unsure', note: `This seems to combine ${sum}. Together that is ${rupees(agreed)}.` };
    parts.set(l.id, found.map((f, i) => ({ section: f.rate!.section, agreed: amounts[i]! })));
    return { ...priced(l, line, found[0]!.rate!, agreed, `Compared with ${sum}.`), rate: null };
  }

  function priced(l: ClaimReview['lines'][number], base: Omit<CheckedLine, 'status'>, rate: Rate, full: number, note = ''): CheckedLine {
    const agreed = Math.round(full);
    const over = l.amount - agreed;
    const status = Math.abs(over) <= TOLERANCE ? 'match' : over > 0 ? 'above' : 'below';
    const text = status === 'above' ? `Billed ${rupees(over)} above the agreed rate.` : status === 'below' ? `Billed ${rupees(-over)} less than agreed. Only the billed amount can be claimed.` : '';
    return { ...base, rate, agreed, status, payable: status === 'above' ? agreed : l.amount, note: [note, text].filter(Boolean).join(' ') };
  }

  /** Room days beyond the package's stay are paid, where the agreement says so. */
  function covered(l: ClaimReview['lines'][number], base: Omit<CheckedLine, 'status'>, rate: Rate | undefined): CheckedLine {
    const included: CheckedLine = { ...base, status: 'covered', rate: rate ?? null, agreed: 0, payable: 0, note: `Part of “${packages[0]!.rate.name}”, so it is not paid again.` };
    if (!rate?.amount || !/day/i.test(rate.unit)) return included;
    const allowed = Math.max(...packages.map((p) => percentOf(p.rate.stay) || 0));
    const extra = (l.quantity ?? nights(review)) - allowed;
    if (!allowed || !(extra > 0)) return included;
    if (!tariff.rules.some((r) => /(?:beyond|more than|exceed|extra).*(?:package|stay|day)/i.test(r.text))) return { ...base, status: 'unsure', rate, note: `The stay is ${count(extra, 'day')} longer than the package. The tariff does not say how that is paid.` };
    return priced(l, base, rate, rate.amount * extra, `The package covers ${count(allowed, 'day')}; ${count(extra, 'more day is', 'more days are')} paid at the room rate.`);
  }

  // "The second surgery is paid at 50%": the lower-priced ones are reduced.
  const second = tariff.rules.find((r) => r.kind === 'More than one surgery');
  const surgeries = lines.filter((l) => l.agreed && packages.some((p) => p.id === l.id)).sort((a, b) => b.agreed! - a.agreed!);
  if (surgeries.length > 1) {
    const share = second ? percentOf(second.value) : NaN;
    if (share > 0) {
      for (const l of surgeries.slice(1)) Object.assign(l, priced(l, { ...l }, byId.get(l.rate!.id)!, l.agreed! * share / 100, `Paid at ${share}%, as one of ${surgeries.length} surgeries.`));
      notes.push(`This assumes the surgeries were done in one session: “${second!.text}”`);
    } else notes.push('There is more than one surgery, and the tariff does not say how the others are paid. The full rates were used.');
  }

  for (const d of matches.discounts) {
    if (!d.sure || !(d.percent > 0)) { notes.push(`This discount was not applied, because it depends on something the files do not show: “${d.rule}”`); continue; }
    for (const l of lines) {
      const own = parts.get(l.id) ?? (l.rate ? [{ section: byId.get(l.rate.id)?.section ?? '', agreed: 1 }] : []);
      const share = own.reduce((sum, p) => sum + (d.sections.includes(p.section) ? p.agreed : 0), 0) / (own.reduce((sum, p) => sum + p.agreed, 0) || 1);
      if (l.payable) l.discount += Math.round(l.payable * share * d.percent / 100);
    }
  }

  // Non-medical deductions follow the policy, so the tariff cannot call them too much.
  for (const l of lines) {
    if (!l.deducted || l.payable === null || NON_MEDICAL.test(l.deducted.reason)) continue;
    l.excess = Math.max(0, l.deducted.amount - (l.amount - l.payable));
    if (l.excess <= TOLERANCE) l.excess = 0;
  }

  const total = (pick: (l: CheckedLine) => number) => lines.reduce((sum, l) => sum + pick(l), 0);
  const payable = total((l) => l.payable ?? 0);
  const discount = total((l) => l.discount);
  const expected = payable - discount - (amounts.nonMedical ?? 0) - (amounts.providerDiscount ?? 0) - (amounts.copay ?? 0);
  const { approved, paid, tds, mouDiscount, bill } = amounts;
  const billed = total((l) => l.amount);
  const undecided = lines.filter((l) => l.payable === null);

  const open: string[] = [];
  if (approved === null) open.push('The letter’s approved amount is missing.');
  if (undecided.length) open.push(`${count(undecided.length, 'bill line needs', 'bill lines need')} your decision.`);
  if (bill !== billed) open.push(`The bill lines add up to ${rupees(billed)}, but the bill total is ${bill === null ? 'missing' : rupees(bill)}. Correct them in the review.`);

  const checks: ClaimResult['checks'] = [];
  const check = (ok: boolean, text: string) => checks.push({ ok, text });
  const above = lines.filter((l) => l.status === 'above');
  if (above.length) check(false, `The hospital billed ${rupees(above.reduce((s, l) => s + l.amount - l.agreed!, 0))} above the agreed rates, on ${count(above.length, 'line')}.`);
  const again = lines.filter((l) => l.status === 'covered');
  if (again.length) check(false, `The hospital billed ${rupees(again.reduce((s, l) => s + l.amount, 0))} separately for what the package includes, on ${count(again.length, 'line')}.`);
  const taken = mouDiscount ?? 0;
  if (taken || discount) {
    const same = Math.abs(taken - discount) <= TOLERANCE;
    if (same || !undecided.length) check(same, same ? `The payer’s MOU discount of ${rupees(taken)} is what the tariff gives.` : `The payer took ${rupees(taken)} as MOU discount, but the tariff gives ${rupees(discount)}.`);
  }
  const cut = billed - payable;
  const { difference } = billing(amounts);
  if (difference !== null && !undecided.length && (difference > TOLERANCE || cut > TOLERANCE)) {
    const same = Math.abs(difference - cut) <= TOLERANCE;
    check(same, same ? `The payer took ${rupees(difference)} off the bill, which is what the tariff supports.`
      : difference < 0 ? `The payer approved ${rupees(-difference)} more than the bill after its deductions.`
        : `The payer took ${rupees(difference)} off the bill besides non-medical items, discounts and co-pay. The tariff supports ${rupees(cut)}.`);
  }
  for (const l of lines) if (l.excess) check(false, `On “${l.name}” the payer deducted ${rupees(l.excess)} more than the tariff supports.`);
  if (approved !== null && paid !== null) {
    const missing = approved - (tds ?? 0) - paid;
    check(Math.abs(missing) <= TOLERANCE, Math.abs(missing) <= TOLERANCE ? `The ${rupees(paid)} paid${tds ? ` and ${rupees(tds)} tax` : ''} add up to the approved amount.`
      : `The approved ${rupees(approved)}${tds ? ` less ${rupees(tds)} tax` : ''} is ${rupees(approved - (tds ?? 0))}, but ${rupees(paid)} was paid.`);
  }
  if (amounts.nonMedical) notes.push(`${rupees(amounts.nonMedical)} was deducted as non-medical. A tariff cannot confirm that; check it against the policy.`);
  if (amounts.copay) notes.push(`${rupees(amounts.copay)} was deducted as co-pay, which the policy sets, not the tariff.`);
  if (lines.some((l) => l.payable && /room/i.test([l.rate?.unit, l.rate?.name, ...(l.combines?.names ?? [])].join(' '))) && tariff.rules.some((r) => r.kind === 'GST')) notes.push(`GST is not added here. The tariff says: “${tariff.rules.find((r) => r.kind === 'GST')!.text}”`);

  const gap = approved === null ? null : approved - expected;
  return {
    verdict: open.length || gap === null ? 'cannot' : Math.abs(gap) <= TOLERANCE ? 'balanced' : gap < 0 ? 'short' : 'over',
    gap, open, payable, cut, discount, expected, approved, lines, checks: checks.sort((a, b) => Number(a.ok) - Number(b.ok)), notes,
  };
}

/** Which agreements a claim's files name, best first. `certain` if exactly one fits fully. */
export function rankTariffs(text: string, tariffs: ClaimTariff[]): { ranked: ClaimTariff[]; certain: ClaimTariff | null } {
  const all = plain(text);
  const names = (name: string) => Boolean(name) && all.includes(plain(name));
  const scored = tariffs.map((t) => ({
    t, full: names(t.insurer) && names(t.hospital) && (!t.tpa || names(t.tpa)),
    score: 4 * Number(names(t.insurer)) + 2 * Number(names(t.hospital)) + Number(names(t.tpa)) + Number(names(t.network)),
  })).sort((a, b) => b.score - a.score);
  const full = scored.filter((s) => s.full);
  return { ranked: scored.map((s) => s.t), certain: full.length === 1 ? full[0]!.t : null };
}

/** The tariff's room for what the bill calls it: "PRIVATE" or "Single private room" is "Private". */
export function roomFor(printed: string, rooms: string[]): string {
  const said = new Set(printed.toLowerCase().replace(/\bpvt\b/g, 'private').match(/\p{L}+/gu) ?? []);
  const fits = rooms.map((room) => ({ room, words: (room.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => !['room', 'ward', 'bed'].includes(w)) }))
    .filter(({ words }) => words.length && words.every((w) => said.has(w))).sort((a, b) => b.words.length - a.words.length);
  return fits[0]?.room ?? '';
}
