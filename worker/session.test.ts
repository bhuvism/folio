import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { SignJWT } from 'jose';
import type { Env } from './env.ts';
import worker from './index.ts';

const ORIGIN = 'http://localhost:8787';
const SECRET = 'x'.repeat(40);

/** The real tables in memory, behind the few D1 calls that sessions use. */
function setup() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_init', '0003_session_version']) {
    db.exec(readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), 'utf8'));
  }
  const state = { broken: false };
  const prepare = (sql: string) => ({
    bind: (...values: (string | number)[]) => ({
      first: async () => db.prepare(sql).get(...values) ?? null,
      run: async () => { if (state.broken) throw new Error('database down'); return db.prepare(sql).run(...values); },
    }),
  });
  const env = { SESSION_SECRET: SECRET, DEV_LOGIN: 'true', GOOGLE_SIGN_IN: 'false', DB: { prepare } } as unknown as Env;
  const call = (path: string, method = 'GET', cookie = '') => worker.fetch(
    new Request(`${ORIGIN}/api${path}`, { method, headers: { origin: ORIGIN, cookie } }), env, {} as ExecutionContext,
  );
  const signIn = async (as = '') => (await call(`/auth/dev${as}`, 'POST')).headers.get('set-cookie')!.split(';')[0]!;
  const user = async (cookie: string) => (await (await call('/me', 'GET', cookie)).json() as { user: { id: string } | null }).user;
  return { state, call, signIn, user };
}

test('signing out ends every session of that user, and nobody else’s', async () => {
  const { call, signIn, user } = setup();
  const [laptop, phone, other] = [await signIn(), await signIn(), await signIn('?as=approver')];
  assert.deepEqual(Object.keys((await user(laptop))!).sort(), ['email', 'id', 'name']);

  const out = await call('/auth/signout', 'POST', laptop);
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie')!, /session=;.*Max-Age=0/);
  assert.equal(await user(laptop), null); // a copy of the cookie
  assert.equal(await user(phone), null);
  assert.equal((await call('/documents', 'GET', laptop)).status, 401);
  assert.ok(await user(other));
});

test('an ended session cannot sign the user out again', async () => {
  const { call, signIn, user } = setup();
  const old = await signIn();
  await call('/auth/signout', 'POST', old);
  const fresh = await signIn();
  assert.equal((await call('/auth/signout', 'POST', old)).status, 200);
  assert.ok(await user(fresh));
  assert.equal((await call('/auth/signout', 'POST')).status, 200); // no cookie at all
});

test('a session from before this change works until its user signs out', async () => {
  const { call, signIn, user } = setup();
  const { id } = (await user(await signIn()))!;
  const old = `session=${await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id)
    .setExpirationTime('1h').sign(new TextEncoder().encode(SECRET))}`;
  assert.ok(await user(old));
  await call('/auth/signout', 'POST', old);
  assert.equal(await user(old), null);
});

test('a sign-out that could not be saved is not reported as done', async () => {
  const { state, call, signIn, user } = setup();
  const cookie = await signIn();
  state.broken = true;
  const out = await call('/auth/signout', 'POST', cookie);
  assert.equal(out.status, 500);
  assert.equal(out.headers.get('set-cookie'), null); // still signed in, so the button says "Try again"
  assert.ok(await user(cookie));
});
