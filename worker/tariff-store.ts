import readExcel from 'read-excel-file/universal-single-thread';
import type { Rate, Rule, TariffDetail, TariffSummary, User } from '../shared/types.ts';
import { FinalError } from './analyzer.ts';
import type { Env } from './env.ts';
import { fromPages, fromSheets, partyKey, type ReadPage, type ReadTariff } from './tariff-read.ts';

const STUCK_MS = 6 * 3_600_000;
const ROWS_PER_INSERT = 500;
export const SUMMARY = `id, status, insurer, tpa, network, hospital, reference, valid_from AS validFrom, valid_to AS validTo, ends_on AS endsOn,
  version, file_name AS fileName, uploaded_by AS uploadedBy, uploaded_at AS uploadedAt, error`;
const RATE = 'id, section, code, name, room, unit, amount, amount_text AS amountText, stay, includes, source, problem';

export const log = (env: Env, id: string, actor: string, action: string, detail = '') =>
  env.TARIFFS_DB.prepare('INSERT INTO history (tariff_id, at, actor, action, detail) VALUES (?, ?, ?, ?, ?)').bind(id, Date.now(), actor, action, detail);

/** Reads an uploaded file into a draft. Excel is read here; a PDF or picture by document-intelligence. */
export async function readJob(env: Env, id: string, lastTry: boolean): Promise<'done' | 'retry'> {
  const row = await env.TARIFFS_DB.prepare(`SELECT file_mime AS mime FROM tariffs WHERE id = ? AND status = 'reading'`).bind(id).first<{ mime: string }>();
  if (!row) return 'done'; // a repeated message
  try {
    const file = await env.TARIFF_FILES.get(id);
    if (!file) throw new FinalError('The file is missing. Please upload it again.');
    const read = row.mime.includes('spreadsheet') ? await readSheets(await file.blob()) : fromPages(await readPages(env, await file.arrayBuffer()));
    if (!read.rates.length) throw new FinalError('No table with rates was found in this file.');
    await saveDraft(env, id, read);
  } catch (err) {
    console.error(`tariff ${id}: ${(err as Error).message}`);
    const final = err instanceof FinalError;
    if (!final && !lastTry) return 'retry';
    await fail(env, id, final ? err.message : 'This file could not be read. Please try uploading it again.');
  }
  return 'done';
}

async function readSheets(file: Blob): Promise<ReadTariff> {
  let sheets;
  try {
    sheets = await readExcel(file);
  } catch {
    throw new FinalError('This Excel file could not be opened. It may be damaged or protected by a password.');
  }
  return fromSheets(sheets as Parameters<typeof fromSheets>[0]);
}

const UNREADABLE: Record<string, string> = {
  unreadable: 'This file could not be opened. It may be damaged or protected by a password.',
  too_many_pages: 'This file has too many pages. Please split it.',
  quota: 'Today’s limit for reading files is used up. Please upload it again tomorrow.',
};

/** The file is sent as it is, so document-intelligence needs no access to the tariff bucket. */
async function readPages(env: Env, file: ArrayBuffer): Promise<ReadPage[]> {
  if (env.ANALYZER === 'sample') throw new FinalError('PDFs can only be read once this app is deployed. Use an Excel file here.');
  const res = await env.INTELLIGENCE.fetch('https://document-intelligence/analyze/read', { method: 'POST', body: file });
  if (res.ok) return (await res.json<{ pages: ReadPage[] }>()).pages;
  const { error = 'unknown' } = await res.json<{ error?: string }>().catch(() => ({ error: 'unknown' }));
  if (UNREADABLE[error]) throw new FinalError(UNREADABLE[error]);
  throw new Error(`document-intelligence: HTTP ${res.status} ${error}`);
}

async function saveDraft(env: Env, id: string, t: ReadTariff): Promise<void> {
  const db = env.TARIFFS_DB;
  const inserts: D1PreparedStatement[] = [];
  const rates = t.rates.map((r, i) => ({ ...r, id: crypto.randomUUID(), position: i + 1 }));
  for (let i = 0; i < rates.length; i += ROWS_PER_INSERT) {
    inserts.push(db.prepare(`INSERT INTO rates (id, tariff_id, position, section, code, name, room, unit, amount, amount_text, stay, includes, source, problem)
      SELECT value->>'id', ?, value->>'position', value->>'section', value->>'code', value->>'name', value->>'room', value->>'unit', value->>'amount',
        value->>'amountText', value->>'stay', value->>'includes', value->>'source', value->>'problem' FROM json_each(?)`)
      .bind(id, JSON.stringify(rates.slice(i, i + ROWS_PER_INSERT))));
  }
  const rules = t.rules.map((r, i) => ({ ...r, id: crypto.randomUUID(), position: i + 1 }));
  await db.batch([
    ...inserts,
    db.prepare(`INSERT INTO rules (id, tariff_id, position, kind, value, text, source)
      SELECT value->>'id', ?, value->>'position', value->>'kind', value->>'value', value->>'text', value->>'source' FROM json_each(?)`).bind(id, JSON.stringify(rules)),
    db.prepare(`UPDATE tariffs SET status = 'draft', insurer = ?, tpa = ?, network = ?, hospital = ?, party_key = ?, reference = ?,
      valid_from = ?, valid_to = ?, ends_on = ?, warnings = ? WHERE id = ?`)
      .bind(t.insurer, t.tpa, t.network, t.hospital, partyKey(t), t.reference, t.validFrom, t.validTo, t.validTo, JSON.stringify(t.warnings), id),
    log(env, id, 'Folio', 'read', `${rates.length} rates and ${rules.length} rules`),
  ]);
}

const fail = (env: Env, id: string, error: string) => env.TARIFFS_DB.batch([
  env.TARIFFS_DB.prepare(`UPDATE tariffs SET status = 'failed', error = ? WHERE id = ? AND status = 'reading'`).bind(error, id),
  log(env, id, 'Folio', 'failed', error),
]);

/** A last attempt that was cut off never gets to record its failure. */
export async function failStuck(env: Env): Promise<void> {
  const { results } = await env.TARIFFS_DB.prepare(`SELECT id FROM tariffs WHERE status = 'reading' AND uploaded_at < ?`).bind(Date.now() - STUCK_MS).all<{ id: string }>();
  for (const { id } of results) await fail(env, id, 'This took too long. Please try uploading it again.');
}

interface Row extends TariffSummary {
  partyKey: string; revision: number; warnings: string; approvedBy: string | null; approvedAt: number | null; fileSha256: string;
}

export async function load(env: Env, id: string, user: User): Promise<TariffDetail | null> {
  const db = env.TARIFFS_DB;
  const row = await db.prepare(`SELECT ${SUMMARY}, party_key AS partyKey, revision, warnings, approved_by AS approvedBy, approved_at AS approvedAt,
    file_sha256 AS fileSha256 FROM tariffs WHERE id = ?`).bind(id).first<Row>();
  if (!row) return null;
  const [rates, rules, history] = await db.batch([
    db.prepare(`SELECT ${RATE} FROM rates WHERE tariff_id = ? ORDER BY position, rowid`).bind(id),
    db.prepare('SELECT id, kind, value, text, source FROM rules WHERE tariff_id = ? ORDER BY position, rowid').bind(id),
    db.prepare('SELECT at, actor, action, detail FROM history WHERE tariff_id = ? ORDER BY id DESC').bind(id),
  ]);
  const detail = { rates: rates!.results as Rate[], rules: rules!.results as Rule[], history: history!.results as TariffDetail['history'] };
  const { partyKey: _, warnings, ...rest } = row;
  const draft = row.status === 'draft';
  const plan = draft ? await planApproval(env, row) : { effect: null, blocked: null, changes: [] };
  const open = detail.rates.filter((r) => r.problem).length;
  const changedByMe = row.uploadedBy === user.email || detail.history.some((h) => h.action === 'edited' && h.actor === user.email);
  const whyNot = !draft ? null
    : !row.insurer || !row.hospital || !row.validFrom || !row.validTo ? 'Fill in the insurer, the hospital and both dates first.'
      : row.validFrom > row.validTo ? 'The end date is before the start date.'
        : !detail.rates.length ? 'There are no rates.'
          : open ? `${open} ${open === 1 ? 'rate needs' : 'rates need'} checking first.`
            : plan.blocked ?? (!user.tariffs?.includes('approve') ? 'Waiting for somebody who may approve tariffs.'
              : changedByMe ? 'You uploaded or edited this tariff, so somebody else has to approve it.' : null);
  return { ...rest, ...detail, warnings: JSON.parse(warnings) as string[], canEdit: draft, canApprove: draft && !whyNot, whyNot, effect: plan.effect };
}

interface Plan { effect: string | null; blocked: string | null; changes: { id: string; endsOn: string | null; note: string }[] }

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** What approving this version does to the approved ones for the same insurer, TPA, network and hospital. */
async function planApproval(env: Env, t: Pick<Row, 'id' | 'partyKey' | 'validFrom' | 'validTo'>): Promise<Plan> {
  if (!t.validFrom || !t.validTo) return { effect: null, blocked: null, changes: [] };
  const { results } = await env.TARIFFS_DB.prepare(`SELECT id, version, valid_from AS validFrom, ends_on AS endsOn FROM tariffs
    WHERE party_key = ? AND status = 'approved' AND id <> ? AND valid_from <= ? AND ends_on >= ? ORDER BY valid_from`)
    .bind(t.partyKey, t.id, t.validTo, t.validFrom).all<{ id: string; version: number; validFrom: string; endsOn: string }>();
  const changes: Plan['changes'] = [];
  const effects: string[] = [];
  for (const old of results) {
    if (old.endsOn > t.validTo) {
      return { effect: null, changes: [], blocked: `Version ${old.version} runs until ${old.endsOn}, after this one ends. Approving this would leave days without a tariff, so correct the dates first.` };
    }
    if (old.validFrom < t.validFrom) {
      const endsOn = dayBefore(t.validFrom);
      changes.push({ id: old.id, endsOn, note: `Ends on ${endsOn}, when a newer version starts` });
      effects.push(`version ${old.version} will end on ${endsOn}`);
    } else {
      changes.push({ id: old.id, endsOn: null, note: 'Replaced by a newer version for the same dates' });
      effects.push(`version ${old.version} will be replaced`);
    }
  }
  return { effect: effects.length ? `If you approve this, ${effects.join(' and ')}.` : null, blocked: null, changes };
}

/** All or nothing. The database checks every condition again, so two approvals at once cannot both pass. */
export async function approve(env: Env, id: string, user: User, revision: number): Promise<string | null> {
  const db = env.TARIFFS_DB;
  const t = await load(env, id, user);
  if (!t) return 'Tariff not found.';
  if (!t.canApprove) return t.whyNot ?? 'This tariff is no longer a draft.';
  if (t.revision !== revision) return 'This tariff was changed after you opened it. Please check it again.';
  const plan = await planApproval(env, { id, partyKey: partyKey(t), validFrom: t.validFrom, validTo: t.validTo });
  await db.batch([
    ...plan.changes.flatMap((c) => [
      c.endsOn ? db.prepare('UPDATE tariffs SET ends_on = ? WHERE id = ?').bind(c.endsOn, c.id)
        : db.prepare(`UPDATE tariffs SET status = 'replaced' WHERE id = ?`).bind(c.id),
      log(env, c.id, user.email, c.endsOn ? 'ended' : 'replaced', c.note),
    ]),
    // No row if somebody edited it meanwhile: NULL then breaks the status rule and undoes the whole batch.
    db.prepare(`UPDATE tariffs SET status = CASE WHEN revision = ? THEN 'approved' END, approved_by = ?, approved_at = ?,
      version = (SELECT COALESCE(MAX(version), 0) + 1 FROM tariffs v WHERE v.party_key = tariffs.party_key) WHERE id = ?`)
      .bind(revision, user.email, Date.now(), id),
    log(env, id, user.email, 'approved', `${t.rates.length} rates and ${t.rules.length} rules, valid ${t.validFrom} to ${t.validTo}`),
  ]);
  await backUp(env).catch((err: Error) => console.error(`tariff backup: ${err.message}`)); // the hourly run tries again
  return null;
}

/** A complete copy of each approved version next to its original file, outside the database. */
export async function backUp(env: Env): Promise<void> {
  const db = env.TARIFFS_DB;
  const { results } = await db.prepare(`SELECT id FROM tariffs WHERE status IN ('approved', 'replaced') AND backed_up_at IS NULL LIMIT 20`).all<{ id: string }>();
  for (const { id } of results) {
    const key = `backups/${id}.json`;
    if (!(await env.TARIFF_FILES.head(key))) { // the bucket is locked, so a copy can be written only once
      const [tariff, rates, rules, history] = await db.batch(
        ['tariffs WHERE id = ?', 'rates WHERE tariff_id = ? ORDER BY position', 'rules WHERE tariff_id = ? ORDER BY position', 'history WHERE tariff_id = ? ORDER BY id']
          .map((from) => db.prepare(`SELECT * FROM ${from}`).bind(id)),
      );
      await env.TARIFF_FILES.put(key, JSON.stringify({ tariff: tariff!.results[0], rates: rates!.results, rules: rules!.results, history: history!.results }),
        { httpMetadata: { contentType: 'application/json' } });
    }
    await db.prepare('UPDATE tariffs SET backed_up_at = ? WHERE id = ?').bind(Date.now(), id).run();
  }
}
