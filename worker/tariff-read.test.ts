import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import readExcel from 'read-excel-file/universal-single-thread';
import { describeRule, fromPages, fromSheets, paise } from './tariff-read.ts';

const sample = async (name: string) => {
  const file = await readFile(new URL(`../samples/${name}`, import.meta.url));
  return fromSheets((await readExcel(new Blob([file]))) as never);
};

test('reads every rate and rule of the example tariff', async () => {
  const t = await sample('example-tariff-2026.xlsx');
  assert.deepEqual([t.insurer, t.tpa, t.network, t.hospital], ['Example Health Insurance', 'Example TPA Services', 'Example Preferred Network', 'Sample City Hospital']);
  assert.deepEqual([t.validFrom, t.validTo], ['2026-01-01', '2026-12-31']);
  assert.equal(t.rates.length, 16 * 3 + 5 + 10 + 4);
  assert.deepEqual(t.rates.filter((r) => r.problem), []);
  assert.deepEqual(t.warnings, []);
  assert.equal(t.rates[0]!.source, 'Packages, row 11');
  const hernia = t.rates.filter((r) => r.code === 'GEN-04');
  assert.deepEqual(hernia.map((r) => [r.room, r.amount]), [['General ward', 6_800_000], ['Semi-private', 8_500_000], ['Private', 9_900_000]]);
  assert.equal(t.rates.find((r) => r.code === 'RM-01')!.unit, 'per day');
  assert.equal(t.rates.find((r) => r.code === 'IMP-04')!.amountText, 'At invoice price');
  assert.deepEqual(t.rules.map((r) => [r.kind, r.value]), [
    ['More than one surgery', '50%'], ['Other', ''], ['Other', ''], ['Co-pay', ''], ['Discount', '10%'], ['GST', '5%'], ['Submission deadline', '7 days'], ['Tax deducted', ''],
  ]);
});

test('reads the revision', async () => {
  const t = await sample('example-tariff-2026-july-revision.xlsx');
  assert.deepEqual([t.validFrom, t.validTo, t.rates.length], ['2026-07-01', '2027-12-31', 70]);
  assert.equal(t.rates.find((r) => r.code === 'GEN-04' && r.room === 'Private')!.amount, 10_400_000);
});

test('amounts are read only when they are plain', () => {
  assert.deepEqual(['42,000', 'Rs. 1,08,000/-', '₹ 320.50', 42000].map((v) => paise(v)), [4_200_000, 10_800_000, 32_050, 4_200_000]);
  for (const v of ['', '-', '42,00', '10,000 - 12,000', '5%', '0', 0, null]) assert.equal(paise(v), null, String(v));
});

const page = (rows: string[][], text: string | null) => [{ number: 1, text, content: { title: '', details: [], notes: [], tables: [{ title: 'Packages', columns: ['Procedure', 'General ward', 'Private'], rows }] } }];

test('flags a PDF row that differs from the stored text, and a line that was missed', () => {
  const text = 'Procedure General ward Private\nHernia repair 68,000 99,000\nCataract 21,000 29,000';
  const problems = (rows: string[][]) => fromPages(page(rows, text)).rates.map((r) => Boolean(r.problem));
  assert.deepEqual(problems([['Hernia repair', '68,000', '99,000']]), [false, false]);
  assert.deepEqual(problems([['Hernia repair', '66,000', '99,000']]), [true, true]);
  assert.deepEqual(problems([['Hernia repair', '99,000', '68,000']]), [true, true]);
  assert.match(fromPages(page([['Hernia repair', '68,000', '99,000']], text)).warnings.join(), /missed: “Cataract/);
  assert.match(fromPages(page([['Hernia repair', '68,000', '99,000']], null)).warnings.join(), /is a scan/);
});

test('flags repeats and unclear amounts', () => {
  const t = fromPages(page([['Cataract', '21,000', '-'], ['Cataract', '22,000', '29,000']], null));
  assert.deepEqual(t.rates.map((r) => Boolean(r.problem)), [true, true, true, true]);
  assert.deepEqual(describeRule('Bills must reach us within 15 days of discharge.'), { kind: 'Submission deadline', value: '15 days' });
});
