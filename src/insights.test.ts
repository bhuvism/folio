import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Comparison } from '../shared/types.ts';
import { calendarEvent, daysUntil, span, when } from './dates.ts';
import { healthLinks } from './health-links.ts';
import { nextSteps } from './next-steps.ts';

test('counts days by the calendar and never promises extra time', () => {
  const now = new Date(2026, 11, 25, 23, 59);
  assert.deepEqual(['2026-12-25', '2026-12-26', '2026-12-24', '2027-12-25'].map((d) => daysUntil(d, now)), [0, 1, -1, 365]);
  assert.deepEqual([1, 59, 121, 729, 1095].map(span), ['1 day', '59 days', '3 months', '23 months', '2 years']);
  assert.deepEqual([0, 1, 5, -1].map(when), ['today', 'tomorrow', 'in 5 days', '1 day ago']);
});

test('writes a calendar event with a reminder', () => {
  const ics = calendarEvent('Licence; expires', '2026-12-31', 30, new Date('2026-12-25T00:00:00Z'));
  for (const line of ['DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270101', 'SUMMARY:Licence\\; expires', 'TRIGGER:-P30D', 'DTSTAMP:20261225T000000Z']) assert.ok(ics.includes(`${line}\r\n`), line);
});

test('gives advice for the right side of the range only', () => {
  const links = (over: Partial<Comparison>) => healthLinks({ table: 0, row: 0, test: '', result: '', unit: '', reference: '', outcome: 'below', level: 'attention', topic: 'iron', ...over }).map((l) => l.text).join();
  assert.match(links({}), /Iron in your food/);
  assert.doesNotMatch(links({ outcome: 'above' }), /food/);
  assert.match(links({ outcome: 'within', level: 'borderline', value: 51, low: 50, high: 150 }), /food/);
  assert.doesNotMatch(links({ outcome: 'within', level: 'borderline', value: 149, low: 50, high: 150 }), /food/);
  assert.equal(links({ outcome: 'within', level: 'normal' }), '');
});

test('links to a country’s renewal page only when the document says which country', () => {
  const links = (country: string | null) => nextSteps({
    type: 'driving_licence', pages: [1, 1], confidence: 1, needsReview: false, reviewReasons: [], fields: { issuing_country: { value: country, confidence: 1 } },
  }).links.length;
  assert.deepEqual([links('India'), links('GBR'), links('Indiana, USA'), links(null)], [1, 1, 0, 0]);
});
