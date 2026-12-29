import { Hono, type Context } from 'hono';
import { isDate } from '../shared/read-dates.ts';
import type { AmountKey, BillLine, ClaimAmounts, ClaimReview, User } from '../shared/types.ts';
import { currentUser } from './auth.ts';
import { checkReview, decide, detail, fileKey, listClaims, removeClaims, row, tariffsOn, type Part } from './claim-store.ts';
import type { Env } from './env.ts';
import { cleanName, sniffMime } from './files.ts';
import { takeClaim } from './quota.ts';

type Ctx = Context<{ Bindings: Env; Variables: { user: User } }>;
const DAY_MS = 86_400_000;

/** Hospital bills checked against agreed rates. Only for the people listed in TARIFF_TEAM; each sees only their own claims. */
export const claimRoutes = new Hono<{ Bindings: Env; Variables: { user: User } }>();

claimRoutes.use('*', async (c, next) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Please sign in.' }, 401);
  if (!user.claims) return c.json({ error: 'You do not have access to claims.' }, 403);
  c.set('user', user);
  await next();
});

async function fileFrom(c: Ctx): Promise<{ file: ArrayBuffer; mime: string } | Response> {
  const maxMb = Number(c.env.MAX_FILE_MB);
  const length = Number(c.req.header('content-length'));
  if (!(length > 0)) return c.json({ error: 'The file is empty.' }, 400);
  if (length > maxMb * 1024 * 1024) return c.json({ error: `Files can be up to ${maxMb} MB.` }, 413);
  const file = await c.req.arrayBuffer();
  const mime = sniffMime(new Uint8Array(file, 0, Math.min(16, file.byteLength)));
  return mime ? { file, mime } : c.json({ error: 'Only PDF, PNG and JPEG files are supported.' }, 415);
}

claimRoutes.get('/', async (c) => c.json({ claims: await listClaims(c.env, c.get('user').id) }));

claimRoutes.get('/tariffs', async (c) => {
  const date = c.req.query('date') ?? '';
  return isDate(date) ? c.json({ tariffs: await tariffsOn(c.env, date) }) : c.json({ error: 'Give the admission date.' }, 400);
});

/** The bill comes first and is read at once; the letter follows in its own request, unless it is in the same file. */
claimRoutes.post('/', async (c) => {
  if (c.req.query('consent') !== 'yes') return c.json({ error: 'Please confirm you may upload these documents.' }, 400);
  const got = await fileFrom(c);
  if (got instanceof Response) return got;
  const user = c.get('user');
  if (!(await takeClaim(c.env, user.id))) return c.json({ error: 'You have reached today’s limit for claims.' }, 429);
  const id = crypto.randomUUID();
  const now = Date.now();
  await c.env.FILES.put(fileKey(id, 'bill'), got.file, { httpMetadata: { contentType: got.mime } });
  try {
    await c.env.DB.prepare(`INSERT INTO claims (id, user_id, status, bill_name, one_file, consented_at, created_at, started_at, expires_at) VALUES (?, ?, 'reading', ?, ?, ?, ?, ?, ?)`)
      .bind(id, user.id, cleanName(c.req.query('name')), c.req.query('both') === 'yes' ? 1 : 0, now, now, now, now + Number(c.env.RETENTION_DAYS) * DAY_MS).run();
    await c.env.JOBS.create({ params: { claimId: id, step: 'bill' } });
  } catch (err) {
    await removeClaims(c.env, [id]);
    throw err;
  }
  return c.json({ id }, 201);
});

const NOT_FOUND = { error: 'Claim not found.' };
const owned = async (c: Ctx) => {
  const r = await row(c.env, c.req.param('id')!);
  return r?.userId === c.get('user').id ? r : null;
};

claimRoutes.post('/:id/letter', async (c) => {
  const r = await owned(c);
  if (!r) return c.json(NOT_FOUND, 404);
  if (r.status !== 'reading' || r.oneFile || r.letterName) return c.json({ error: 'This claim already has its letter.' }, 409);
  const got = await fileFrom(c);
  if (got instanceof Response) return got;
  await c.env.FILES.put(fileKey(r.id, 'letter'), got.file, { httpMetadata: { contentType: got.mime } });
  await c.env.DB.prepare('UPDATE claims SET letter_name = ?, started_at = ? WHERE id = ?').bind(cleanName(c.req.query('name')), Date.now(), r.id).run();
  await c.env.JOBS.create({ params: { claimId: r.id, step: 'letter' } });
  return c.json({ id: r.id }, 201);
});

claimRoutes.get('/:id', async (c) => {
  const r = await owned(c);
  return r ? c.json(await detail(c.env, r)) : c.json(NOT_FOUND, 404);
});

claimRoutes.get('/:id/file/:part', async (c) => {
  const part = c.req.param('part');
  const r = await owned(c);
  const file = r && (part === 'bill' || part === 'letter') ? await c.env.FILES.get(fileKey(r.id, part as Part)) : null;
  if (!file) return c.json({ error: 'File not found.' }, 404);
  // Shown in the browser: the type was read from the file itself, and is only ever a PDF or a picture.
  return c.body(file.body, 200, { 'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream', 'Content-Disposition': 'inline' });
});

const KEYS: AmountKey[] = ['bill', 'nonMedical', 'providerDiscount', 'mouDiscount', 'copay', 'patientPaid', 'approved', 'tds', 'paid'];
const text = (v: unknown, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 1e12;

/** The person's version, checked field by field. What was read from the letter's table cannot be changed here. */
export function reviewFrom(body: Partial<ClaimReview>, before: ClaimReview): ClaimReview | string {
  const amounts = {} as ClaimAmounts;
  for (const key of KEYS) {
    const v = body.amounts?.[key] ?? null;
    if (v !== null && !money(v)) return 'One of the amounts is not valid.';
    amounts[key] = v;
  }
  if (!Array.isArray(body.lines) || !body.lines.length) return 'Add at least one bill line.';
  if (body.lines.length > 1000) return 'A claim can have up to 1,000 bill lines.';
  const lines: BillLine[] = [];
  for (const l of body.lines) {
    const name = text(l?.name, 300);
    if (!name || !money(l.amount)) return 'Every bill line needs a name and an amount.';
    if (l.quantity !== null && !(typeof l.quantity === 'number' && l.quantity > 0 && l.quantity <= 100_000)) return `The quantity of “${name}” is not valid.`;
    lines.push({ id: `l${lines.length + 1}`, name, amount: l.amount, quantity: l.quantity, page: Number.isInteger(l.page) ? l.page : null });
  }
  const [admitted, discharged, paidOn] = [text(body.admitted, 10), text(body.discharged, 10), text(body.paidOn, 10)];
  if (!isDate(admitted)) return 'Give the admission date: it decides which tariff applies.';
  if (!isDate(discharged) || discharged < admitted) return 'Give the discharge date. It cannot be before the admission.';
  if (paidOn && !isDate(paidOn)) return 'The payment date is not valid.';
  return {
    number: text(body.number), patient: text(body.patient), admitted, discharged, reference: text(body.reference), paidOn,
    tariffId: text(body.tariffId, 60), room: text(body.room, 80), amounts, lines, deductions: before.deductions,
  };
}

claimRoutes.post('/:id/check', async (c) => {
  const r = await owned(c);
  if (!r) return c.json(NOT_FOUND, 404);
  if (!r.review || (r.status !== 'review' && r.status !== 'done')) return c.json({ error: 'This claim is not ready to be checked.' }, 409);
  const review = reviewFrom(await c.req.json<Partial<ClaimReview>>(), JSON.parse(r.review) as ClaimReview);
  if (typeof review === 'string') return c.json({ error: review }, 400);
  const problem = await checkReview(c.env, review);
  if (problem) return c.json({ error: problem }, 400);
  const { meta } = await c.env.DB.prepare(`UPDATE claims SET status = 'checking', error = NULL, review = ?, matches = NULL, choices = '{}', verdict = NULL, started_at = ? WHERE id = ? AND status IN ('review', 'done')`)
    .bind(JSON.stringify(review), Date.now(), r.id).run();
  if (meta.changes) await c.env.JOBS.create({ params: { claimId: r.id, step: 'check' } });
  return c.json({ ok: true });
});

/** `line` may be '*' for every line without a rate; `choice` null takes a decision back. */
claimRoutes.put('/:id/lines', async (c) => {
  const r = await owned(c);
  if (!r) return c.json(NOT_FOUND, 404);
  if (r.status !== 'done') return c.json({ error: 'This claim has not been checked yet.' }, 409);
  const { line, choice } = await c.req.json<{ line?: unknown; choice?: unknown }>();
  const problem = await decide(c.env, r, text(line, 20), choice === null ? null : text(choice, 60));
  return problem ? c.json({ error: problem }, 400) : c.json({ ok: true });
});

claimRoutes.delete('/:id', async (c) => {
  const r = await owned(c);
  if (!r) return c.json(NOT_FOUND, 404);
  await removeClaims(c.env, [r.id]);
  return c.json({ ok: true });
});
