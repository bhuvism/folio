// Does a fresh deploy really work? Reads only the page and the version, and with TEST_COPY_SECRET
// also uploads a made-up file, waits for its result and deletes it.
// SMOKE_URL (or TEST_COPY_URL): the address. SMOKE_VERSION: the version that has to answer.
import { readFileSync } from 'node:fs';
import { SignJWT } from 'jose';

const { TEST_COPY_SECRET, SMOKE_VERSION } = process.env;
const BASE = process.env.SMOKE_URL || process.env.TEST_COPY_URL;
if (!BASE) fail('SMOKE_URL or TEST_COPY_URL is missing');
const LIMIT_MS = Number(process.env.SMOKE_LIMIT_MS) || 2 * 60_000;
const EVERY_MS = Number(process.env.SMOKE_EVERY_MS) || 2_000;
const started = Date.now();
const headers = { Origin: new URL(BASE).origin };

// A new version takes a moment to reach every place.
const health = await until('/api/health', (r) => !SMOKE_VERSION || r.version === SMOKE_VERSION, (r) => `version "${r.version}" answers, not "${SMOKE_VERSION}"`);
const page = await send('/');
const html = await page.text();
const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
if (!page.ok || !script) fail(`the page is not there: HTTP ${page.status}`);
const code = await send(script);
if (!code.ok || !/javascript/.test(code.headers.get('content-type') ?? '')) fail(`the page's code is not there: HTTP ${code.status}`);
console.log(`ok: version "${health.version}" and the page answer`);

if (TEST_COPY_SECRET) {
  // The test copy has no sign-in, so this makes its own short session for its one user.
  const token = await new SignJWT({ version: 0 }).setProtectedHeader({ alg: 'HS256' }).setSubject('smoke-test')
    .setIssuedAt().setExpirationTime('10 minutes').sign(new TextEncoder().encode(TEST_COPY_SECRET));
  headers.Cookie = `session=${token}`;
  const { user } = await json('/api/me');
  if (user?.id !== 'smoke-test') fail('the session is not accepted: is TEST_COPY_SECRET right? Otherwise run npm run testcopy:setup');

  const file = readFileSync(new URL('../samples/example-hospital-bill.pdf', import.meta.url));
  const { id } = await json('/api/documents?name=smoke-test.pdf&consent=yes', { method: 'POST', body: file });
  try {
    const doc = await until(`/api/documents/${id}`, (r) => r.status === 'done' || r.status === 'failed', (r) => `the file is still "${r.status}"`);
    if (doc.status !== 'done') fail(`the file was not read: ${doc.error}`);
    if (doc.result?.sample !== true) fail('the test copy uses the real service: ANALYZER has to be "sample"');
  } finally {
    await json(`/api/documents/${id}`, { method: 'DELETE' });
  }
  if ((await send(`/api/documents/${id}`)).status !== 404) fail('the file was not deleted');
  console.log(`ok: a file was uploaded, read and deleted, after ${Math.round((Date.now() - started) / 1000)} s`);
}

function send(path, init) {
  return fetch(new URL(path, BASE), { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
}

async function json(path, init) {
  const res = await send(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path.split('?')[0]}: HTTP ${res.status} ${body.error ?? ''}`);
  return body;
}

/** Asks again until the answer is the one we wait for. */
async function until(path, ready, describe) {
  let last = 'no answer';
  while (Date.now() - started < LIMIT_MS) {
    try {
      const body = await json(path);
      if (ready(body)) return body;
      last = describe(body);
    } catch (err) {
      last = err.message;
    }
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
  }
  throw new Error(`gave up after ${LIMIT_MS / 1000} s: ${last}`);
}

function fail(message) {
  throw new Error(message);
}
