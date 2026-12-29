import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { amountOf, claimFrom } from '../shared/claim.ts';
import type { Analysis } from '../shared/types.ts';

// What the real reader returned for samples/example-claim-letter.pdf, which is made up.
const raw = await readFile(new URL('./fixtures/example-claim.json', import.meta.url), 'utf8');
const read = (from = '', to = ''): Analysis => JSON.parse(from ? raw.replaceAll(from, to) : raw) as Analysis;
const amounts = (a: Analysis) => Object.fromEntries(claimFrom(a)!.rows.map((r) => [r.key, r.amount === null ? null : r.amount / 100]));
const problems = (a: Analysis) => claimFrom(a)!.checks.filter((c) => !c.ok).map((c) => c.text).join('\n');

test('fills in the billing fields from the printed pages', () => {
  assert.deepEqual(amounts(read()), {
    bill: 111000, nonMedical: null, admissible: 111000, providerDiscount: 0, mouDiscount: null, copay: 10000, difference: 0, patientPaid: 10000, final: 101000,
  });
  const claim = claimFrom(read())!;
  assert.deepEqual([claim.number, claim.admitted, claim.discharged], ['900012345', '2026-05-04', '2026-05-06']);
  assert.match(claim.rows.find((r) => r.key === 'patientPaid')!.note!, /only once/);
});

test('finds the five planted mistakes and nothing else', () => {
  const found = problems(read()).split('\n');
  for (const p of [/claim form says ₹1,11,000/, /name differs/, /16 days after discharge.*delay reason/, /lab report” is ticked/, /Hernia mesh.*no implant sticker/]) assert.ok(found.some((f) => p.test(f)), String(p));
  assert.equal(found.length, 5, found.join('\n'));
});

test('notices money that does not add up', () => {
  assert.match(problems(read('"12000.00"', '"11000.00"')), /add up to ₹1,10,000, not ₹1,11,000/);
  assert.match(problems(read('"111000/-"', '"110000/-"')), /bill total differs/);
  assert.match(problems(read('10% or maximum up to Rs.10000', '5% or maximum up to Rs.10000')), /rule gives ₹5,550/);
  const cut = read('101000', '96000');
  assert.equal(amounts(cut).difference, 5000);
  assert.equal(amounts(cut).final, 96000);
  assert.match(problems(cut), /₹5,000 was not approved/);
});

test('does not take the closing lines of a bill for items', () => {
  const a = read();
  const [items, closing] = a.segments.find((s) => s.type === 'hospital_bill')!.content!.tables;
  items!.rows.push(...closing!.rows.map((r) => { const [label, value] = r.filter(Boolean); return ['', label!, '', '', value!]; }));
  a.segments.find((s) => s.type === 'hospital_bill')!.content!.tables = [items!];
  assert.equal(claimFrom(a)!.rows.at(-1)!.amount, 10_100_000);
  assert.doesNotMatch(problems(a), /add up/);
});

test('is quiet about files that are not claims', () => {
  assert.equal(claimFrom({ segments: read().segments.filter((s) => s.type === 'hospital_bill' || s.type === 'discharge_summary').map((s) => ({ ...s, content: { ...s.content!, tables: [] } })) }), null);
  assert.equal(claimFrom({ segments: [] }), null);
  assert.deepEqual(['0', '66279/-', 'Rs. 57,994.00', '₹ 1,08,000', '12.10.2026', '12.5%', ''].map(amountOf), [0, 6627900, 5799400, 10800000, null, null, null]);
});
