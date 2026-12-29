import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import readExcel from 'read-excel-file/universal-single-thread';
import { amountOf, readClaim } from '../shared/claim.ts';
import { compare, exactMatches, rankTariffs, roomFor } from '../shared/compare.ts';
import type { Analysis, ClaimMatches, ClaimReview, ClaimTariff, LineChoice, Rate, Rule } from '../shared/types.ts';
import { reviewFrom } from '../worker/claim-routes.ts';
import { withoutName } from '../worker/claim-store.ts';
import { fromSheets } from '../worker/tariff-read.ts';

// What the real reader and the real models returned for the made-up files in samples/.
const fixture = <T>(name: string) => JSON.parse(readFileSync(new URL(`./fixtures/example-${name}.json`, import.meta.url), 'utf8')) as T;
const read = fromSheets(await readExcel(new Blob([readFileSync(new URL('../samples/example-tariff-2026.xlsx', import.meta.url))])) as Parameters<typeof fromSheets>[0]);
const tariff = { rates: read.rates.map((r, i): Rate => ({ ...r, id: `r${i}` })), rules: read.rules.map((r, i): Rule => ({ ...r, id: `u${i}` })) };
const matches = fixture<ClaimMatches>('matches');
const rate = (code: string, room = '') => tariff.rates.find((r) => r.code === code && r.room === room)!.id;

function reviewOf(letter: 'short' | 'balanced', mou: string): ClaimReview {
  const [bill, second] = [fixture<Analysis>('bill'), fixture<Analysis>(`letter-${letter}`)];
  const on = <T extends { page: number }>(items: T[]) => items.map((x) => ({ ...x, page: x.page + 1 }));
  const moved = second.segments.map((s) => ({ ...s, pages: [2, 2] as [number, number], content: { details: on(s.content!.details), tables: on(s.content!.tables), notes: on(s.content!.notes) } }));
  const r = readClaim({ segments: [...bill.segments, ...moved] }, (page) => (page === 1 ? 'bill' : 'letter'));
  assert.equal(r.amounts.mouDiscount, null); // "PPN / MOU concession" is left to the model
  return {
    number: r.number!, patient: r.patient!, admitted: r.admitted!, discharged: r.discharged!, reference: r.reference!, paidOn: r.paidOn!, tariffId: 't',
    room: roomFor(r.room!, ['General ward', 'Semi-private', 'Private']), amounts: { ...r.amounts, mouDiscount: amountOf(mou) }, lines: r.lines, deductions: r.deductions,
  };
}
const short = reviewOf('short', '316.00');
const only = (lines: [name: string, quantity: number, rupees: number][], approved: number, change: Partial<ClaimReview> = {}): ClaimReview => ({
  ...short, deductions: [], lines: lines.map(([name, quantity, amount], i) => ({ id: `l${i + 1}`, page: 1, name, quantity, amount: amount * 100 })),
  amounts: { bill: lines.reduce((s, l) => s + l[2] * 100, 0), approved: approved * 100, nonMedical: null, providerDiscount: null, mouDiscount: null, copay: null, patientPaid: null, tds: null, paid: null }, ...change,
});
const none: ClaimMatches = { lines: {}, discounts: [] };

test('reads the bill and the letter into the billing fields', () => {
  assert.deepEqual([short.number, short.patient, short.admitted, short.discharged, short.room, short.reference, short.paidOn],
    ['900054321', 'Rohan Sample', '2026-05-11', '2026-05-15', 'Semi-private', 'EXMP0000123456', '2026-06-02']);
  assert.deepEqual(short.amounts, { bill: 9585000, nonMedical: 136000, providerDiscount: null, mouDiscount: 31600, copay: 500000, patientPaid: null, approved: 6784400, tds: 678400, paid: 6106000 });
  assert.equal(short.lines.length, 9);
  assert.deepEqual(short.lines[1], { id: 'l2', page: 1, name: 'ROOM RENT - SEMI PVT', quantity: 4, amount: 1520000 });
  assert.equal(short.deductions.length, 5);
});

test('says short, by how much and on which line', () => {
  const r = compare(short, tariff, matches, {});
  assert.deepEqual([r.verdict, r.expected, r.gap, r.discount, r.cut], ['short', 7126400, -342000, 69600, 1753000]);
  assert.deepEqual(r.lines.map((l) => l.status), ['match', 'above', 'match', 'above', 'match', 'below', 'covered', 'billed', 'billed']);
  assert.match(r.lines[1]!.note, /covers 3 days; 1 more day is paid/);
  assert.equal(r.lines[1]!.excess, 380000);
  assert.ok(r.checks.some((c) => /took ₹21,330 off the bill.*supports ₹17,530/.test(c.text)));
});

test('says balanced only when everything is settled', () => {
  const right = reviewOf('balanced', '696.00');
  const unexplained = { ...right, deductions: [] }; // now nothing settles the two lines without a rate
  assert.equal(compare(unexplained, tariff, matches, {}).verdict, 'cannot');
  const taken: Record<string, LineChoice> = { l8: 'billed', l9: 'billed' };
  assert.equal(compare(unexplained, tariff, matches, taken).verdict, 'balanced');
  const r = compare(right, tariff, matches, {});
  assert.deepEqual([r.verdict, r.gap, r.lines.some((l) => l.excess)], ['balanced', 0, false]);
  assert.equal(compare({ ...right, amounts: { ...right.amounts, approved: null } }, tariff, matches, {}).verdict, 'cannot');
  assert.equal(compare({ ...right, amounts: { ...right.amounts, bill: 9600000 } }, tariff, matches, {}).verdict, 'cannot');
  assert.equal(compare({ ...right, amounts: { ...right.amounts, approved: 7200000 } }, tariff, matches, {}).verdict, 'over');
  assert.ok(compare({ ...right, amounts: { ...right.amounts, paid: 6000000 } }, tariff, matches, {}).checks.some((c) => !c.ok && /but ₹60,000 was paid/.test(c.text)));
});

test('never uses a rate it is not sure of', () => {
  const match = { section: 'Tests', name: 'Complete blood count', covered: false, sure: false };
  const r = compare(only([['Blood test', 1, 320]], 320), tariff, { ...none, lines: { l1: match } }, {});
  assert.deepEqual([r.verdict, r.lines[0]!.status, r.lines[0]!.payable], ['cannot', 'unsure', null]);
  assert.equal(compare(only([['Blood test', 1, 320]], 320), tariff, { ...none, lines: { l1: match } }, { l1: rate('LAB-01') }).verdict, 'balanced');
  const lap = { l1: { section: 'Surgical and treatment packages', name: 'Cholecystectomy, laparoscopic', covered: false, sure: true } };
  assert.equal(compare(only([['Lap chole', 1, 70000]], 70000, { room: 'Suite' }), tariff, { ...none, lines: lap }, {}).lines[0]!.status, 'unsure');
  const alone = { l1: { section: '', name: '', covered: true, sure: true } }; // "covered", but there is no package on the bill
  assert.equal(compare(only([['Nursing', 1, 900]], 0), tariff, { ...none, lines: alone }, {}).lines[0]!.status, 'unsure');
});

const daily = (id: string, name: string, rupees: number | null, section = 'Room', unit = 'per day'): Rate =>
  ({ id, section, code: '', name, room: '', unit, amount: rupees === null ? null : rupees * 100, amountText: '', stay: '', includes: '', source: '', problem: null });
const is = (name: string, more: object = {}, section = 'Room') => ({ section, name, covered: false, sure: true, ...more });

test('a line that combines two agreed items is compared with their sum, after a person confirms it', () => {
  const apart = { rates: [daily('a', 'Room rent', 4000), daily('b', 'Nursing', 1000, 'Care')], rules: [] };
  const both = { ...none, lines: { l1: is('Room rent', { also: [{ section: 'Care', name: 'Nursing' }] }) } };
  const claim = only([['Room Rent & Nursing', 2, 10500]], 10000);
  const before = compare(claim, apart, both, {});
  assert.deepEqual([before.verdict, before.lines[0]!.status, before.lines[0]!.combines], ['cannot', 'unsure', { names: ['Room rent', 'Nursing'], agreed: 1000000 }]);
  const after = compare(claim, apart, both, { l1: 'sum' });
  assert.deepEqual([after.verdict, after.lines[0]!.status, after.lines[0]!.payable], ['balanced', 'above', 1000000]);
  assert.equal(compare(claim, apart, both, { l1: 'a' }).lines[0]!.payable, 800000, 'one rate can still be chosen');
  // A discount on one of the two sections only lowers that part.
  const discount = { ...both, discounts: [{ rule: '10% on care', percent: 10, sections: ['Care'], sure: true }] };
  assert.equal(compare(claim, apart, discount, { l1: 'sum' }).discount, 20000);
  // Without an amount for each part there is no sum, whatever was chosen.
  const open = { ...apart, rates: [apart.rates[0]!, daily('b', 'Nursing', null, 'Care')] };
  assert.deepEqual([compare(claim, open, both, { l1: 'sum' }).lines[0]!.payable, compare(claim, open, both, {}).lines[0]!.combines!.agreed], [null, null]);
});

test('two charges under one agreed rate are not both paid in full without asking', () => {
  const together = { rates: [daily('a', 'Room rent incl. nursing', 5000)], rules: [] };
  const same = { ...none, lines: { l1: is('Room rent incl. nursing', { part: true }), l2: is('Room rent incl. nursing', { part: true, sure: false }) } };
  const claim = only([['Room Rent', 1, 4500], ['Nursing', 1, 1500]], 5000);
  const before = compare(claim, together, same, {});
  assert.deepEqual([before.verdict, before.lines.map((l) => [l.status, l.payable, l.shares])], ['cannot', [['unsure', null, ['l1', 'l2']], ['unsure', null, ['l1', 'l2']]]]);
  const one = compare(claim, together, same, { l1: 'one:a', l2: 'one:a' });
  assert.deepEqual([one.verdict, one.lines.map((l) => l.payable)], ['balanced', [450000, 50000]]);
  assert.deepEqual(compare(claim, together, same, { l1: 'own:a', l2: 'own:a' }).lines.map((l) => l.payable), [450000, 150000]);
  // What is too much comes off the line where the payer took it, so that is not called unfair.
  const taken = compare({ ...claim, deductions: [{ name: 'Room Rent', amount: 100000, reason: 'Above tariff' }] } as ClaimReview, together, same, { l1: 'one:a', l2: 'one:a' });
  assert.deepEqual(taken.lines.map((l) => [l.payable, l.excess]), [[350000, 0], [150000, 0]]);
  // Below the agreed rate, both are paid as billed.
  assert.equal(compare(only([['Room Rent', 1, 3000], ['Nursing', 1, 1000]], 4000), together, same, { l1: 'one:a', l2: 'one:a' }).verdict, 'balanced');
  // Chosen by hand it asks too; the same charge on two days, or two visits, does not.
  assert.equal(compare(claim, together, none, { l1: 'a', l2: 'a' }).verdict, 'cannot');
  const days = { ...none, lines: { l1: is('Room rent incl. nursing'), l2: is('Room rent incl. nursing') } };
  assert.equal(compare(only([['Room 01/05', 1, 5000], ['Room 02/05', 1, 5000]], 10000), together, days, {}).verdict, 'balanced');
  const visit = { rates: [daily('v', 'Consultation', 500, 'Room', 'per visit')], rules: [] };
  assert.equal(compare(only([['Dr A', 1, 500], ['Dr B', 1, 500]], 1000), visit, { ...none, lines: { l1: is('Consultation'), l2: is('Consultation') } }, {}).verdict, 'balanced');
});

test('pays the second surgery at half, and an implant by its invoice', () => {
  const review = only([['Gall bladder', 1, 70000], ['Appendix', 1, 52000], ['Drain', 1, 3000]], 99000);
  const r = compare(review, tariff, none, { l1: rate('GEN-03', 'Semi-private'), l2: rate('GEN-01', 'Semi-private'), l3: rate('IMP-04') });
  assert.deepEqual(r.lines.map((l) => [l.status, l.payable]), [['match', 7000000], ['above', 2600000], ['invoice', null]]);
  assert.equal(compare(review, tariff, none, { l1: rate('GEN-03', 'Semi-private'), l2: rate('GEN-01', 'Semi-private'), l3: 'billed' }).verdict, 'balanced');
});

test('leaves out a discount that depends on something else', () => {
  const lines = { l1: { section: 'Tests', name: 'ECG', covered: false, sure: true } };
  const discount = { rule: '5% if paid within 15 days', percent: 5, sections: ['Tests'], sure: false };
  const r = compare(only([['ECG', 1, 250]], 250), tariff, { lines, discounts: [discount] }, {});
  assert.deepEqual([r.discount, r.verdict], [0, 'balanced']);
  assert.match(r.notes.join(), /15 days/);
});

test('finds the agreement and the room without guessing', () => {
  const t = (id: string, change: Partial<ClaimTariff> = {}): ClaimTariff => ({ id, version: 1, insurer: 'Example Health Insurance', tpa: 'Example TPA Services', network: 'N', hospital: 'Sample City Hospital', validFrom: '', endsOn: '', rooms: [], ...change });
  const text = 'SAMPLE CITY HOSPITAL ... Example Health Insurance ... example tpa services';
  assert.equal(rankTariffs(text, [t('b', { insurer: 'Other' }), t('a')]).certain?.id, 'a');
  assert.equal(rankTariffs(text, [t('a'), t('b', { network: 'M' })]).certain, null); // two networks: a person chooses
  const rooms = ['General ward', 'Semi-private', 'Private'];
  assert.deepEqual(['SEMI PVT', 'Single private room', 'PRIVATE', 'general', 'Suite'].map((r) => roomFor(r, rooms)), ['Semi-private', 'Private', 'Private', 'General ward', '']);
  assert.deepEqual(exactMatches({ lines: [{ id: 'l1', page: 1, name: 'hernia mesh - STANDARD', quantity: 1, amount: 1 }] }, tariff.rates).l1?.name, 'Hernia mesh, standard');
});

test('checks what the page sends, and keeps the patient’s name from the model', () => {
  assert.deepEqual(reviewFrom(short, short), short);
  const bad = (change: object) => typeof reviewFrom({ ...short, ...change } as ClaimReview, short);
  for (const change of [{ admitted: 'soon' }, { discharged: '2026-05-01' }, { lines: [] }, { lines: [{ ...short.lines[0], amount: -5 }] }, { lines: [{ ...short.lines[0], quantity: 0 }] }, { amounts: { ...short.amounts, bill: 1.5 } }]) assert.equal(bad(change), 'string', JSON.stringify(change));
  assert.deepEqual((reviewFrom({ ...short, deductions: [] }, short) as ClaimReview).deductions, short.deductions);
  assert.equal(withoutName('PHARMACY ROHAN SAMPLE 12/05', 'Rohan Sample'), 'PHARMACY 12/05');
});
