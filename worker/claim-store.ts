import { amountOf, readClaim, type ClaimReading, type Slot } from '../shared/claim.ts';
import { compare, exactMatches, plain, rankTariffs, roomFor } from '../shared/compare.ts';
import type {
  AmountKey, Analysis, ClaimDetail, ClaimListItem, ClaimMatches, ClaimReview, ClaimTariff, LineChoice, Rate, Rule, Segment, Verdict,
} from '../shared/types.ts';
import sampleMatches from '../src/fixtures/example-matches.json' with { type: 'json' };
import { FinalError, takeResult } from './analyzer.ts';
import type { Env } from './env.ts';

const STUCK_MS = 6 * 3_600_000;
const RATE = 'id, section, code, name, room, unit, amount, amount_text AS amountText, stay, includes, source, problem';
export type Part = 'bill' | 'letter';
export const fileKey = (id: string, part: Part) => `claims/${id}/${part}`;

interface Row {
  id: string; userId: string; status: ClaimDetail['status']; error: string | null; billName: string; letterName: string | null; oneFile: number;
  bill: string | null; letter: string | null; review: string | null; matches: string | null; choices: string; verdict: Verdict | null; createdAt: number; expiresAt: number;
}
const COLUMNS = `id, user_id AS userId, status, error, bill_name AS billName, letter_name AS letterName, one_file AS oneFile, bill_result AS bill, letter_result AS letter,
  review, matches, choices, verdict, created_at AS createdAt, expires_at AS expiresAt`;

export const row = (env: Env, id: string) => env.DB.prepare(`SELECT ${COLUMNS} FROM claims WHERE id = ? AND expires_at > ?`).bind(id, Date.now()).first<Row>();

export async function listClaims(env: Env, userId: string): Promise<ClaimListItem[]> {
  const { results } = await env.DB.prepare(`SELECT id, status, error, bill_name AS billName, letter_name AS letterName, created_at AS createdAt, expires_at AS expiresAt,
    review->>'number' AS number, review->>'patient' AS patient, verdict FROM claims WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 100`)
    .bind(userId, Date.now()).all<ClaimListItem>();
  return results;
}

/** Approved versions that applied on a day, each with the rooms it prices. */
export async function tariffsOn(env: Env, date: string): Promise<ClaimTariff[]> {
  const { results } = await env.TARIFFS_DB.prepare(`SELECT id, version, insurer, tpa, network, hospital, valid_from AS validFrom, ends_on AS endsOn,
    (SELECT json_group_array(room) FROM (SELECT room FROM rates WHERE tariff_id = tariffs.id AND room <> '' GROUP BY room ORDER BY MIN(position))) AS rooms
    FROM tariffs WHERE status = 'approved' AND valid_from <= ? AND ends_on >= ? ORDER BY insurer, hospital, version LIMIT 200`)
    .bind(date, date).all<Omit<ClaimTariff, 'rooms'> & { rooms: string }>();
  return results.map((t) => ({ ...t, rooms: JSON.parse(t.rooms) as string[] }));
}

/** Both files as one run of pages: the letter's pages are counted on from the bill's. */
function together(r: Pick<Row, 'bill' | 'letter' | 'oneFile'>): { segments: Segment[]; slot: Slot } {
  const bill = JSON.parse(r.bill!) as Analysis;
  if (r.oneFile) return { segments: bill.segments, slot: () => undefined };
  const letter = JSON.parse(r.letter!) as Analysis;
  const on = <T extends { page: number }>(items: T[]) => items.map((x) => ({ ...x, page: x.page + bill.pageCount }));
  const moved = letter.segments.map((s): Segment => ({
    ...s, pages: [s.pages[0] + bill.pageCount, s.pages[1] + bill.pageCount],
    ...(s.content ? { content: { details: on(s.content.details), tables: on(s.content.tables), notes: on(s.content.notes) } } : {}),
  }));
  return { segments: [...bill.segments, ...moved], slot: (page) => (page <= bill.pageCount ? 'bill' : 'letter') };
}

const readBoth = (r: Pick<Row, 'bill' | 'letter' | 'oneFile'>): ClaimReading => {
  const { segments, slot } = together(r);
  return readClaim({ segments }, slot);
};

async function ask<T>(env: Env, path: string, body: unknown): Promise<T> {
  const res = await env.INTELLIGENCE.fetch(`https://document-intelligence${path}`, { method: 'POST', body: JSON.stringify(body) });
  if (res.ok) return res.json<T>();
  const { error = 'unknown' } = await res.json<{ error?: string }>().catch(() => ({ error: 'unknown' }));
  if (error === 'quota') throw new FinalError('Today’s limit for checking claims is used up. Please try again tomorrow.');
  if (res.status === 400) throw new FinalError('This claim or its tariff is too large to check in one go.');
  throw new Error(`document-intelligence${path}: HTTP ${res.status} ${error}`);
}

const NEEDED: AmountKey[] = ['bill', 'nonMedical', 'providerDiscount', 'mouDiscount', 'copay', 'approved', 'tds', 'paid'];

/** Letters name the same amount in many ways, so a model points at the ones no rule here knows. */
async function fillGaps(env: Env, reading: ClaimReading): Promise<void> {
  const wanted = NEEDED.filter((k) => reading.amounts[k] === null);
  const facts = [...new Map(reading.facts.map((f) => [`${plain(f.label)}|${f.value}`, f])).values()].slice(0, 400);
  if (env.ANALYZER === 'sample' || !wanted.length || !facts.length) return;
  try {
    const { picks } = await ask<{ picks: Partial<Record<AmountKey, number>> }>(env, '/claims/fields', {
      wanted, facts: facts.map(({ label, value }) => ({ label: label.slice(0, 200), value: value.slice(0, 60) })),
    });
    for (const key of wanted) {
      const fact = picks[key] === undefined ? undefined : facts[picks[key]];
      if (!fact) continue;
      reading.amounts[key] = amountOf(fact.value);
    }
  } catch (err) {
    console.error(`claim fields: ${(err as Error).message}`); // the person fills them in
  }
}

/** The files as a first draft of the review. */
async function draft(env: Env, r: Pick<Row, 'bill' | 'letter' | 'oneFile'>): Promise<ClaimReview> {
  const reading = readBoth(r);
  await fillGaps(env, reading);
  const day = reading.admitted ?? '';
  const { certain } = rankTariffs(JSON.stringify(together(r).segments), day ? await tariffsOn(env, day) : []);
  return {
    number: reading.number ?? '', patient: reading.patient ?? '', admitted: day, discharged: reading.discharged ?? '', reference: reading.reference ?? '', paidOn: reading.paidOn ?? '',
    tariffId: certain?.id ?? '', room: certain && reading.room ? roomFor(reading.room, certain.rooms) : '',
    amounts: reading.amounts, lines: reading.lines, deductions: reading.deductions,
  };
}

/** The file of this part, or null if it has been read or the claim is gone. */
export async function partToRead(env: Env, id: string, part: Part): Promise<string | null> {
  const r = await row(env, id);
  return r?.status === 'reading' && !r[part] ? fileKey(id, part) : null;
}

/** Saves what one of the two files says; whichever comes second also prepares the review. */
export async function readPart(env: Env, id: string, part: Part, lastTry: boolean, reading: string | null): Promise<'done' | 'retry'> {
  const column = part === 'bill' ? 'bill_result' : 'letter_result'; // never from a request
  return attempt(env, id, 'reading', lastTry, 'We could not read this claim. Please upload it again.', async (r) => {
    if (!r[part]) {
      const result = JSON.stringify(await takeResult(fileKey(id, part), reading, env));
      await env.DB.prepare(`UPDATE claims SET ${column} = ? WHERE id = ?`).bind(result, id).run();
    }
    const now = await row(env, id);
    if (!now?.bill || (!now.oneFile && !now.letter)) return;
    await env.DB.prepare(`UPDATE claims SET status = 'review', review = ? WHERE id = ? AND status = 'reading'`).bind(JSON.stringify(await draft(env, now)), id).run();
  });
}

async function tariffOf(env: Env, id: string): Promise<{ rates: Rate[]; rules: Rule[] }> {
  const [rates, rules] = await env.TARIFFS_DB.batch([
    env.TARIFFS_DB.prepare(`SELECT ${RATE} FROM rates WHERE tariff_id = ? ORDER BY position, rowid`).bind(id),
    env.TARIFFS_DB.prepare('SELECT id, kind, value, text, source FROM rules WHERE tariff_id = ? ORDER BY position, rowid').bind(id),
  ]);
  return { rates: rates!.results as Rate[], rules: rules!.results as Rule[] };
}

/** The tariff must be an approved one that applied on the day of admission, whatever the page sent. */
export async function checkReview(env: Env, review: ClaimReview): Promise<string | null> {
  const tariff = (await tariffsOn(env, review.admitted)).find((t) => t.id === review.tariffId);
  if (!tariff) return 'Choose an approved tariff that applied on the admission date.';
  if (tariff.rooms.length ? !tariff.rooms.includes(review.room) : review.room) return 'Choose the room as the tariff names it.';
  return null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A bill line as it is sent to the model: some hospitals print the patient's name on every line. */
export function withoutName(line: string, patient: string): string {
  const parts = patient.split(/\s+/).filter((w) => w.length > 2);
  const bare = parts.length ? line.replace(new RegExp(`(?<!\\p{L})(?:${parts.map(escape).join('|')})(?!\\p{L})`, 'giu'), '') : line;
  return bare.replace(/\s+/g, ' ').trim().slice(0, 300) || 'Unnamed item';
}

/** Finds the agreed item for each bill line. The sums follow when the claim is shown. */
export async function checkClaim(env: Env, id: string, lastTry: boolean): Promise<'done' | 'retry'> {
  return attempt(env, id, 'checking', lastTry, 'The check did not finish. Please try again.', async (r) => {
    const review = JSON.parse(r.review!) as ClaimReview;
    const tariff = await tariffOf(env, review.tariffId);
    const items = [...new Map(tariff.rates.map((x) => [`${x.section}|${x.name}`, x])).values()];
    const discounts = tariff.rules.filter((x) => x.kind === 'Discount');
    const exact = exactMatches(review, tariff.rates);
    const matches: ClaimMatches = env.ANALYZER === 'sample' ? sampleMatches : { lines: {}, discounts: [] };
    if (env.ANALYZER !== 'sample') {
      const answer = await ask<{ matches: { item: number | null; also?: number[]; part?: boolean; covered: boolean; sure: boolean }[]; discounts: { sections: string[]; sure: boolean }[] }>(env, '/claims/match', {
        lines: review.lines.map((l) => withoutName(l.name, review.patient)),
        items: items.map((x) => ({ name: x.name.slice(0, 300), section: x.section.slice(0, 200), includes: [x.stay, x.includes].filter(Boolean).join('. ').slice(0, 600) })),
        discounts: discounts.map((x) => x.text.slice(0, 1000)),
      });
      matches.lines = Object.fromEntries(review.lines.map((l, i) => {
        const m = answer.matches[i]!;
        const item = m.item === null ? undefined : items[m.item];
        const same = exact[l.id];
        const also = item ? (m.also ?? []).flatMap((n) => (items[n] ? [{ section: items[n].section, name: items[n].name }] : [])) : [];
        const part = m.part ?? false;
        return [l.id, same ? { ...same, part, covered: m.covered, sure: m.covered ? m.sure : true }
          : { section: item?.section ?? '', name: item?.name ?? '', also, part, covered: m.covered, sure: m.sure }];
      }));
      matches.discounts = discounts.map((x, i) => ({ rule: x.text, percent: Number.parseFloat(x.value) || 0, ...answer.discounts[i]! }));
    }
    const { verdict } = compare(review, tariff, matches, {});
    await env.DB.prepare(`UPDATE claims SET status = 'done', matches = ?, choices = '{}', verdict = ? WHERE id = ? AND status = 'checking'`).bind(JSON.stringify(matches), verdict, id).run();
  });
}

async function attempt(env: Env, id: string, status: 'reading' | 'checking', lastTry: boolean, message: string, work: (r: Row) => Promise<void>): Promise<'done' | 'retry'> {
  const r = await row(env, id);
  if (r?.status !== status) return 'done'; // deleted, or a repeated message
  try {
    await work(r);
  } catch (err) {
    console.error(`claim ${id} ${status}: ${(err as Error).message}`);
    const final = err instanceof FinalError;
    if (!final && !lastTry) return 'retry';
    await fail(env, id, status, final ? err.message : message);
  }
  return 'done';
}

/** A failed check goes back to the review, so nothing the person entered is lost. */
const fail = (env: Env, id: string, status: 'reading' | 'checking', message: string) =>
  env.DB.prepare('UPDATE claims SET status = ?, error = ? WHERE id = ? AND status = ?').bind(status === 'checking' ? 'review' : 'failed', message, id, status).run();

export async function decide(env: Env, r: Row, line: string, choice: LineChoice | null): Promise<string | null> {
  const review = JSON.parse(r.review!) as ClaimReview;
  const tariff = await tariffOf(env, review.tariffId);
  const [, together, rate] = choice?.match(/^(one:|own:)?(.*)$/s) ?? [];
  const allowed = choice === null || choice === 'billed' || choice === 'covered' || choice === 'sum' || tariff.rates.some((x) => x.id === rate);
  if (!allowed || (line !== '*' && !review.lines.some((l) => l.id === line))) return 'That line or rate does not exist.';
  const choices = JSON.parse(r.choices) as Record<string, LineChoice>;
  const matches = JSON.parse(r.matches!) as ClaimMatches;
  const now = compare(review, tariff, matches, choices).lines;
  const its = now.find((l) => l.id === line);
  if (choice === 'sum' && (its?.combines?.agreed ?? null) === null) return 'This line does not combine agreed rates.';
  if (together && !(its?.shares && its.rate?.id === rate)) return 'This line does not share a rate with another one.';
  // '*' takes every line without a rate as billed, and leaves those that need a closer look.
  // Lines that share a rate are decided together, and a decision taken back is taken back for all of them.
  const shared = /^(?:one|own):/.test(choices[line] ?? '') ? Object.keys(choices).filter((id) => choices[id] === choices[line]) : [line];
  const targets = line === '*' ? now.filter((l) => l.status === 'none').map((l) => l.id) : together ? its!.shares! : choice === null ? shared : [line];
  for (const t of targets) if (choice === null) delete choices[t]; else choices[t] = choice;
  await env.DB.prepare('UPDATE claims SET choices = ?, verdict = ? WHERE id = ?').bind(JSON.stringify(choices), compare(review, tariff, matches, choices).verdict, r.id).run();
  return null;
}

export async function detail(env: Env, r: Row): Promise<ClaimDetail> {
  const review = r.review ? (JSON.parse(r.review) as ClaimReview) : null;
  const read = r.bill && (r.oneFile || r.letter);
  const done = r.status === 'done' && review;
  const tariff = done ? await tariffOf(env, review.tariffId) : null;
  const result = tariff ? compare(review!, tariff, JSON.parse(r.matches!), JSON.parse(r.choices)) : null;
  return {
    id: r.id, status: r.status, error: r.error, billName: r.billName, letterName: r.oneFile ? r.billName : r.letterName, createdAt: r.createdAt, expiresAt: r.expiresAt,
    number: review?.number ?? null, patient: review?.patient ?? null, verdict: result?.verdict ?? r.verdict,
    bill: r.bill ? JSON.parse(r.bill) : null, letter: r.letter ? JSON.parse(r.letter) : null,
    review, readingChecks: read ? readBoth(r).checks : [],
    tariff: done ? (await tariffsOn(env, review.admitted)).find((t) => t.id === review.tariffId) ?? null : null,
    result,
    rates: tariff ? tariff.rates.filter((x) => !x.room || x.room === review!.room).map(({ id, section, code, name, room, amount, amountText }) => ({ id, section, code, name, room, amount, amountText })) : [],
  };
}

/** The files go first: if that fails, the row stays and the hourly clean-up tries again. */
export async function removeClaims(env: Env, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await env.FILES.delete(ids.flatMap((id) => [fileKey(id, 'bill'), fileKey(id, 'letter')]));
  await env.DB.batch(ids.map((id) => env.DB.prepare('DELETE FROM claims WHERE id = ?').bind(id)));
}

export async function tidyClaims(env: Env): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM claims WHERE expires_at <= ? LIMIT 400').bind(Date.now()).all<{ id: string }>();
  await removeClaims(env, results.map((r) => r.id));
  const old = Date.now() - STUCK_MS;
  // One that still waits for its letter is not stuck.
  await env.DB.prepare(`UPDATE claims SET status = CASE status WHEN 'checking' THEN 'review' ELSE 'failed' END, error = 'This took too long. Please try again.'
    WHERE started_at < ? AND (status = 'checking' OR (status = 'reading' AND (one_file = 1 OR letter_name IS NOT NULL)))`).bind(old).run();
}
