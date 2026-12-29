import { Hono } from 'hono';
import { isDate } from '../shared/read-dates.ts';
import type { Rate, TariffDetail, TariffSummary, User } from '../shared/types.ts';
import { currentUser } from './auth.ts';
import type { Env } from './env.ts';
import { cleanName, sniffTariff } from './files.ts';
import { describeRule, paise, partyKey } from './tariff-read.ts';
import { approve, load, log, SUMMARY } from './tariff-store.ts';

type Fields = Record<string, unknown>;
const text = (body: Fields, key: string, max = 200) => String(body[key] ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const rupees = (r: Pick<Rate, 'amount' | 'amountText'>) => (r.amount === null ? r.amountText || 'no amount' : `₹${(r.amount / 100).toLocaleString('en-IN')}`);

/** Agreed rates. Only for the people listed in TARIFF_TEAM. */
export const tariffRoutes = new Hono<{ Bindings: Env; Variables: { user: User } }>();

tariffRoutes.use('*', async (c, next) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Please sign in.' }, 401);
  if (!user.tariffs) return c.json({ error: 'You do not have access to tariffs.' }, 403);
  c.set('user', user);
  await next();
});

tariffRoutes.get('/', async (c) => {
  const { results } = await c.env.TARIFFS_DB.prepare(`SELECT ${SUMMARY} FROM tariffs ORDER BY uploaded_at DESC LIMIT 500`).all<TariffSummary>();
  return c.json({ tariffs: results });
});

tariffRoutes.post('/', async (c) => {
  const user = c.get('user');
  if (!user.tariffs!.includes('upload')) return c.json({ error: 'You may approve tariffs, but not upload them.' }, 403);
  const maxMb = Number(c.env.MAX_FILE_MB);
  const length = Number(c.req.header('content-length'));
  if (!(length > 0)) return c.json({ error: 'The file is empty.' }, 400);
  if (length > maxMb * 1024 * 1024) return c.json({ error: `Files can be up to ${maxMb} MB.` }, 413);
  const file = await c.req.arrayBuffer();
  const mime = sniffTariff(new Uint8Array(file, 0, Math.min(16, file.byteLength)));
  if (!mime) return c.json({ error: 'Only Excel (.xlsx), PDF, PNG and JPEG files are supported.' }, 415);

  const db = c.env.TARIFFS_DB;
  const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', file))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const same = await db.prepare(`SELECT id FROM tariffs WHERE file_sha256 = ? AND status NOT IN ('failed', 'rejected')`).bind(sha256).first<{ id: string }>();
  if (same) return c.json({ error: 'This exact file has already been uploaded.', id: same.id }, 409);

  const id = crypto.randomUUID();
  await c.env.TARIFF_FILES.put(id, file, { httpMetadata: { contentType: mime }, sha256 });
  await db.batch([
    db.prepare(`INSERT INTO tariffs (id, status, file_name, file_mime, file_size, file_sha256, uploaded_by, uploaded_at) VALUES (?, 'reading', ?, ?, ?, ?, ?, ?)`)
      .bind(id, cleanName(c.req.query('name')), mime, file.byteLength, sha256, user.email, Date.now()),
    log(c.env, id, user.email, 'uploaded', cleanName(c.req.query('name'))),
  ]);
  await c.env.JOBS.create({ params: { tariffId: id } });
  return c.json({ id }, 201);
});

/** The approved rates that applied on a day. Never the nearest match: either one version covers it or none does. */
tariffRoutes.get('/applicable', async (c) => {
  const q = c.req.query();
  if (!q.insurer || !q.hospital || !isDate(q.date ?? '')) return c.json({ error: 'Give the insurer, the hospital and a date.' }, 400);
  const key = partyKey({ insurer: q.insurer, tpa: q.tpa ?? '', network: q.network ?? '', hospital: q.hospital });
  const tariff = await c.env.TARIFFS_DB.prepare(`SELECT ${SUMMARY} FROM tariffs WHERE party_key = ? AND status = 'approved' AND valid_from <= ? AND ends_on >= ?`)
    .bind(key, q.date, q.date).first<TariffSummary>();
  return c.json({ tariff });
});

tariffRoutes.get('/:id', async (c) => {
  const tariff = await load(c.env, c.req.param('id'), c.get('user'));
  return tariff ? c.json<TariffDetail>(tariff) : c.json({ error: 'Tariff not found.' }, 404);
});

tariffRoutes.get('/:id/file', async (c) => {
  const row = await c.env.TARIFFS_DB.prepare('SELECT file_name AS name FROM tariffs WHERE id = ?').bind(c.req.param('id')).first<{ name: string }>();
  const file = row && (await c.env.TARIFF_FILES.get(c.req.param('id')));
  if (!file) return c.json({ error: 'File not found.' }, 404);
  return c.body(file.body, 200, {
    'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`,
  });
});

/** Every change to a draft: the change, a new revision, and a line in its history, together or not at all. */
async function edit(env: Env, id: string, user: User, detail: string, change: D1PreparedStatement): Promise<void> {
  await env.TARIFFS_DB.batch([
    change,
    env.TARIFFS_DB.prepare('UPDATE tariffs SET revision = revision + 1 WHERE id = ?').bind(id),
    log(env, id, user.email, 'edited', detail),
  ]);
}

tariffRoutes.use('/:id/*', async (c, next) => {
  if (c.req.method === 'GET') return next();
  const row = await c.env.TARIFFS_DB.prepare('SELECT status FROM tariffs WHERE id = ?').bind(c.req.param('id')).first<{ status: string }>();
  if (!row) return c.json({ error: 'Tariff not found.' }, 404);
  if (row.status !== 'draft') return c.json({ error: 'This tariff can no longer be changed.' }, 409);
  await next();
});

tariffRoutes.put('/:id/details', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<Fields>();
  const next = {
    insurer: text(body, 'insurer'), tpa: text(body, 'tpa'), network: text(body, 'network'), hospital: text(body, 'hospital'),
    reference: text(body, 'reference'), validFrom: text(body, 'validFrom') || null, validTo: text(body, 'validTo') || null,
  };
  for (const d of [next.validFrom, next.validTo]) if (d && !isDate(d)) return c.json({ error: 'That is not a date.' }, 400);
  const before = await c.env.TARIFFS_DB.prepare(`SELECT ${SUMMARY} FROM tariffs WHERE id = ?`).bind(id).first<TariffSummary>();
  const changed = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== before![k]);
  if (!changed.length) return c.json({ ok: true });
  const names = { insurer: 'Insurer', tpa: 'TPA', network: 'Network', hospital: 'Hospital', reference: 'Reference', validFrom: 'Valid from', validTo: 'Valid to' };
  await edit(c.env, id, c.get('user'), changed.map((k) => `${names[k]}: ${before![k] || 'empty'} → ${next[k] || 'empty'}`).join('; '),
    c.env.TARIFFS_DB.prepare(`UPDATE tariffs SET insurer = ?, tpa = ?, network = ?, hospital = ?, party_key = ?, reference = ?, valid_from = ?, valid_to = ?, ends_on = ? WHERE id = ?`)
      .bind(next.insurer, next.tpa, next.network, next.hospital, partyKey(next), next.reference, next.validFrom, next.validTo, next.validTo, id));
  return c.json({ ok: true });
});

function rateFrom(body: Fields): { rate: Omit<Rate, 'id' | 'source' | 'problem'> } | { error: string } {
  const written = text(body, 'amount', 60);
  const amount = paise(written);
  if (amount === null && !/invoice|actual|\bmrp\b/i.test(written)) return { error: 'Give the rate as an amount, such as 42,000, or as “At invoice price”.' };
  const name = text(body, 'name');
  if (!name) return { error: 'Give the name of the item.' };
  return {
    rate: {
      section: text(body, 'section') || 'Rates', code: text(body, 'code', 40), name, room: text(body, 'room', 80), unit: text(body, 'unit', 40),
      amount, amountText: amount === null ? written : '', stay: text(body, 'stay', 80), includes: text(body, 'includes', 500),
    },
  };
}
const label = (r: Pick<Rate, 'code' | 'name' | 'room'>) => [r.code, r.name, r.room].filter(Boolean).join(', ');

tariffRoutes.post('/:id/rates', async (c) => {
  const id = c.req.param('id');
  const parsed = rateFrom(await c.req.json<Fields>());
  if ('error' in parsed) return c.json(parsed, 400);
  const r = parsed.rate;
  await edit(c.env, id, c.get('user'), `Added ${label(r)}: ${rupees(r)}`,
    c.env.TARIFFS_DB.prepare(`INSERT INTO rates (id, tariff_id, position, section, code, name, room, unit, amount, amount_text, stay, includes, source, problem)
      VALUES (?1, ?2, (SELECT COALESCE(MAX(position), 0) + 1 FROM rates WHERE tariff_id = ?2), ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'Added by hand', NULL)`)
      .bind(crypto.randomUUID(), id, r.section, r.code, r.name, r.room, r.unit, r.amount, r.amountText, r.stay, r.includes));
  return c.json({ ok: true }, 201);
});

const rateOf = (env: Env, id: string, rate: string) =>
  env.TARIFFS_DB.prepare('SELECT *, amount_text AS amountText FROM rates WHERE id = ? AND tariff_id = ?').bind(rate, id).first<Rate>();

/** Saving a rate also settles its problem: a person has now looked at it. */
tariffRoutes.put('/:id/rates/:rate', async (c) => {
  const { id, rate } = c.req.param();
  const before = await rateOf(c.env, id, rate);
  if (!before) return c.json({ error: 'Rate not found.' }, 404);
  const parsed = rateFrom(await c.req.json<Fields>());
  if ('error' in parsed) return c.json(parsed, 400);
  const r = parsed.rate;
  const changes = (['section', 'code', 'name', 'room', 'unit', 'stay', 'includes'] as const).filter((k) => r[k] !== before[k]).map((k) => `${k} “${before[k]}” → “${r[k]}”`);
  if (rupees(r) !== rupees(before)) changes.unshift(`${rupees(before)} → ${rupees(r)}`);
  if (!changes.length && !before.problem) return c.json({ ok: true });
  await edit(c.env, id, c.get('user'), `${label(before)}: ${changes.join('; ') || `checked, ${rupees(r)} is right`}`,
    c.env.TARIFFS_DB.prepare(`UPDATE rates SET section = ?, code = ?, name = ?, room = ?, unit = ?, amount = ?, amount_text = ?, stay = ?, includes = ?, problem = NULL WHERE id = ?`)
      .bind(r.section, r.code, r.name, r.room, r.unit, r.amount, r.amountText, r.stay, r.includes, rate));
  return c.json({ ok: true });
});

tariffRoutes.delete('/:id/rates/:rate', async (c) => {
  const { id, rate } = c.req.param();
  const before = await rateOf(c.env, id, rate);
  if (!before) return c.json({ error: 'Rate not found.' }, 404);
  await edit(c.env, id, c.get('user'), `Removed ${label(before)}: ${rupees(before)}`, c.env.TARIFFS_DB.prepare('DELETE FROM rates WHERE id = ?').bind(rate));
  return c.json({ ok: true });
});

tariffRoutes.post('/:id/rules', async (c) => {
  const id = c.req.param('id');
  const rule = text(await c.req.json<Fields>(), 'text', 1000);
  if (!rule) return c.json({ error: 'Write the rule first.' }, 400);
  const { kind, value } = describeRule(rule);
  await edit(c.env, id, c.get('user'), `Added the rule “${rule}”`,
    c.env.TARIFFS_DB.prepare(`INSERT INTO rules (id, tariff_id, position, kind, value, text, source)
      VALUES (?1, ?2, (SELECT COALESCE(MAX(position), 0) + 1 FROM rules WHERE tariff_id = ?2), ?3, ?4, ?5, 'Added by hand')`).bind(crypto.randomUUID(), id, kind, value, rule));
  return c.json({ ok: true }, 201);
});

tariffRoutes.delete('/:id/rules/:rule', async (c) => {
  const { id, rule } = c.req.param();
  const before = await c.env.TARIFFS_DB.prepare('SELECT text FROM rules WHERE id = ? AND tariff_id = ?').bind(rule, id).first<{ text: string }>();
  if (!before) return c.json({ error: 'Rule not found.' }, 404);
  await edit(c.env, id, c.get('user'), `Removed the rule “${before.text}”`, c.env.TARIFFS_DB.prepare('DELETE FROM rules WHERE id = ?').bind(rule));
  return c.json({ ok: true });
});

tariffRoutes.post('/:id/approve', async (c) => {
  const { revision } = await c.req.json<{ revision?: number }>();
  const problem = await approve(c.env, c.req.param('id'), c.get('user'), Number(revision));
  return problem ? c.json({ error: problem }, 409) : c.json({ ok: true });
});

tariffRoutes.post('/:id/reject', async (c) => {
  const id = c.req.param('id');
  const reason = text(await c.req.json<Fields>(), 'reason', 500);
  if (!reason) return c.json({ error: 'Say why you are rejecting it.' }, 400);
  await c.env.TARIFFS_DB.batch([
    c.env.TARIFFS_DB.prepare(`UPDATE tariffs SET status = 'rejected' WHERE id = ?`).bind(id),
    log(c.env, id, c.get('user').email, 'rejected', reason),
  ]);
  return c.json({ ok: true });
});
