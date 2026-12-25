import { Hono } from 'hono';
import type { Analysis, AppConfig, DocumentDetail, DocumentSummary, User } from '../shared/types.ts';
import { analyze, FinalError } from './analyzer.ts';
import {
  accessEnabled, currentUser, devLoginAllowed, googleClientId, signIn, signOut, verifyAccess, verifyGoogle,
} from './auth.ts';
import type { Env, Job } from './env.ts';
import { cleanName, sniffMime } from './files.ts';
import { findJobs } from './jobs.ts';
import { takeQuota } from './quota.ts';

const DAY_MS = 86_400_000;
const STUCK_MS = 6 * 3_600_000;
const MAX_ATTEMPTS = 4; // the first try plus max_retries in wrangler.jsonc
const SUMMARY = 'id, name, size, status, error, created_at AS createdAt, expires_at AS expiresAt';

const app = new Hono<{ Bindings: Env; Variables: { user: User } }>().basePath('/api');

app.onError((err, c) => {
  console.error(`${c.req.method} ${c.req.path}: ${err.message}`);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

app.use(async (c, next) => {
  // A page on another site must not be able to act for a signed-in user.
  if (c.req.method !== 'GET' && c.req.header('origin') !== new URL(c.req.url).origin) {
    return c.json({ error: 'Request blocked.' }, 403);
  }
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.get('/config', (c) =>
  c.json<AppConfig>({
    accessSignIn: accessEnabled(c.env),
    googleClientId: googleClientId(c.env),
    devLogin: devLoginAllowed(c),
    maxFileMb: Number(c.env.MAX_FILE_MB),
    dailyUploads: Number(c.env.USER_DAILY_UPLOADS),
    retentionDays: Number(c.env.RETENTION_DAYS),
  }),
);

app.get('/me', async (c) => c.json({ user: await currentUser(c) }));

// Cloudflare Access guards exactly this path: it runs its login first, then lets
// the browser through with a signed token that is exchanged for our session.
app.get('/auth/access', async (c) => {
  if (!accessEnabled(c.env)) return c.notFound();
  try {
    const { who, expiresAt } = await verifyAccess(c.req.header('cf-access-jwt-assertion') ?? '', c.env);
    await signIn(c, who, expiresAt);
  } catch (err) {
    console.error(`access sign-in: ${(err as Error).message}`);
    return c.redirect('/signin?failed');
  }
  return c.redirect('/documents');
});

app.post('/auth/google', async (c) => {
  const clientId = googleClientId(c.env);
  if (!clientId) return c.notFound();
  const { credential } = await c.req.json<{ credential?: string }>();
  let who;
  try {
    who = await verifyGoogle(String(credential ?? ''), clientId);
  } catch {
    return c.json({ error: 'Google sign-in failed. Please try again.' }, 401);
  }
  return c.json({ user: await signIn(c, who) });
});

app.post('/auth/dev', async (c) => {
  if (!devLoginAllowed(c)) return c.notFound();
  return c.json({ user: await signIn(c, { subject: 'dev:test', email: 'test@example.com', name: 'Test User' }) });
});

app.post('/auth/signout', (c) => {
  signOut(c);
  // Without this, Access would sign the next person at this computer straight back in.
  const home = encodeURIComponent(`${new URL(c.req.url).origin}/`);
  return c.json({ next: accessEnabled(c.env) ? `/cdn-cgi/access/logout?returnTo=${home}` : '/' });
});

app.use('/documents/*', async (c, next) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Please sign in.' }, 401);
  c.set('user', user);
  await next();
});

app.get('/documents', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${SUMMARY} FROM documents WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 100`,
  ).bind(c.get('user').id, Date.now()).all<DocumentSummary>();
  return c.json({ documents: results });
});

app.post('/documents', async (c) => {
  const user = c.get('user');
  const maxMb = Number(c.env.MAX_FILE_MB);
  if (c.req.query('consent') !== 'yes') return c.json({ error: 'Please confirm you may upload this document.' }, 400);
  const length = Number(c.req.header('content-length'));
  if (!(length > 0)) return c.json({ error: 'The file is empty.' }, 400);
  if (length > maxMb * 1024 * 1024) return c.json({ error: `Files can be up to ${maxMb} MB.` }, 413);

  const file = await c.req.arrayBuffer();
  const mime = sniffMime(new Uint8Array(file, 0, Math.min(16, file.byteLength)));
  if (!mime) return c.json({ error: 'Only PDF, PNG and JPEG files are supported.' }, 415);

  const quota = await takeQuota(c.env, user.id);
  if (quota === 'user') return c.json({ error: 'You have reached today’s upload limit.' }, 429);
  if (quota === 'global') return c.json({ error: 'We are at capacity today. Please try again tomorrow.' }, 503);

  const id = crypto.randomUUID();
  const now = Date.now();
  await c.env.FILES.put(id, file, { httpMetadata: { contentType: mime } });
  try {
    await c.env.DB.prepare(
      `INSERT INTO documents (id, user_id, name, mime, size, status, consented_at, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
    ).bind(id, user.id, cleanName(c.req.query('name')), mime, file.byteLength, now, now,
      now + Number(c.env.RETENTION_DAYS) * DAY_MS).run();
    await c.env.JOBS.send({ documentId: id });
  } catch (err) {
    await remove(c.env, [id]);
    throw err;
  }
  return c.json({ id }, 201);
});

app.get('/documents/:id', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT ${SUMMARY}, result FROM documents WHERE id = ? AND user_id = ? AND expires_at > ?`,
  ).bind(c.req.param('id'), c.get('user').id, Date.now()).first<DocumentSummary & { result: string | null }>();
  if (!row) return c.json({ error: 'Document not found.' }, 404);
  return c.json<DocumentDetail>({ ...row, result: row.result ? JSON.parse(row.result) : null });
});

// Only runs when the user asks for it: the job title and country go to another service.
app.get('/documents/:id/jobs', async (c) => {
  const row = await c.env.DB.prepare('SELECT result FROM documents WHERE id = ? AND user_id = ? AND expires_at > ?')
    .bind(c.req.param('id'), c.get('user').id, Date.now()).first<{ result: string | null }>();
  const segments = row?.result ? (JSON.parse(row.result) as Analysis).segments : [];
  const insights = segments.find((s) => s.pages[0] === Number(c.req.query('page')))?.insights;
  if (insights?.kind !== 'resume') return c.json({ error: 'Resume not found.' }, 404);
  try {
    return c.json({ jobs: await findJobs(insights, c.env.HIMALAYAS_API_KEY) });
  } catch (err) {
    console.error((err as Error).message);
    return c.json({ error: 'The job search is not answering right now. Please try again later.' }, 502);
  }
});

app.delete('/documents/:id', async (c) => {
  const owned = await c.env.DB.prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('user').id).first();
  if (!owned) return c.json({ error: 'Document not found.' }, 404);
  await remove(c.env, [c.req.param('id')]);
  return c.json({ ok: true });
});

/** The file goes first: if that fails, the row stays and the hourly cleanup tries again. */
async function remove(env: Env, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await env.FILES.delete(ids);
  await env.DB.batch(ids.map((id) => env.DB.prepare('DELETE FROM documents WHERE id = ?').bind(id)));
}

async function processJob(env: Env, id: string, attempt: number): Promise<'done' | 'retry'> {
  const row = await env.DB.prepare(`UPDATE documents SET status = 'processing' WHERE id = ? AND status != 'done' RETURNING id`)
    .bind(id).first();
  if (!row) return 'done'; // deleted, or a repeated message
  try {
    const result = await analyze(id, env); // files are stored under the document's id
    await env.DB.prepare(`UPDATE documents SET status = 'done', result = ? WHERE id = ?`)
      .bind(JSON.stringify(result), id).run();
    return 'done';
  } catch (err) {
    console.error(`document ${id} attempt ${attempt}: ${(err as Error).message}`);
    const final = err instanceof FinalError;
    if (!final && attempt < MAX_ATTEMPTS) return 'retry';
    await env.DB.prepare(`UPDATE documents SET status = 'failed', error = ? WHERE id = ?`)
      .bind(final ? err.message : 'We could not read this document. Please try uploading it again.', id).run();
    return 'done';
  }
}

export default {
  fetch: app.fetch,
  async queue(batch, env) {
    for (const message of batch.messages) {
      const outcome = await processJob(env, message.body.documentId, message.attempts);
      if (outcome === 'retry') message.retry({ delaySeconds: 30 });
      else message.ack();
    }
  },
  async scheduled(_event, env) {
    const { results } = await env.DB.prepare('SELECT id FROM documents WHERE expires_at <= ? LIMIT 500')
      .bind(Date.now()).all<{ id: string }>();
    await remove(env, results.map((r) => r.id));
    if (results.length) console.log(`deleted ${results.length} expired documents`);

    // A last attempt that was cut off never gets to record its failure.
    const stuck = await env.DB.prepare(
      `UPDATE documents SET status = 'failed', error = ? WHERE status IN ('queued', 'processing') AND created_at < ?`,
    ).bind('This took too long. Please try uploading it again.', Date.now() - STUCK_MS).run();
    if (stuck.meta.changes) console.log(`marked ${stuck.meta.changes} stuck documents as failed`);
  },
} satisfies ExportedHandler<Env, Job>;
