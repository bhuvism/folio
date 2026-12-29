import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Env } from './env.ts';
import { JOB_STEP } from './index.ts';
import { pause, runJob, type Steps } from './run-job.ts';

type Answer = { state: string; error?: string; result?: object };
const DONE: Answer = { state: 'done', result: { pageCount: 1, segments: [] } };

/** Folio's database and document-intelligence, played. `answers`: what each new job says, one per question; the last one stays. */
function world(answers: Answer[][], { status = 'queued', sendFails = 0 } = {}) {
  const log: string[] = [];
  const doc: { status: string; error?: unknown } | null = { status };
  const w = { log, doc: doc as typeof doc | null, jobs: 0 };
  const env = {
    ANALYZER: 'document-intelligence', FILES_BUCKET: 'b',
    DB: { prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({
      first: async () => { if (!w.doc || w.doc.status === 'done') return null; w.doc.status = 'processing'; return { id: args[0] }; },
      run: async () => { if (w.doc) { w.doc.status = /'(\w+)'/.exec(sql)![1]!; if (w.doc.status === 'failed') w.doc.error = args[0]; } return {}; },
    }) }) },
    INTELLIGENCE: { fetch: async (url: string, init?: RequestInit) => {
      const id = url.split('/').at(-1)!;
      if (init?.method === 'POST') {
        if (sendFails-- > 0) { log.push('send failed'); return Response.json({ error: 'unavailable' }, { status: 503 }); }
        log.push('send');
        return Response.json({ job: `job-${++w.jobs}`, state: 'waiting' }, { status: 202 });
      }
      if (init?.method === 'DELETE') { log.push(`forget ${id}`); return new Response(null, { status: 204 }); }
      const mine = answers[Number(id.slice(4)) - 1]!;
      const now = mine.length > 1 ? mine.shift()! : mine[0]!;
      log.push(now.state);
      return Response.json({ job: id, ...now });
    } },
  } as unknown as Env;
  return { w, env };
}

/** Steps as Cloudflare runs them: tried again up to their limit. `keep` is what a run remembers after a restart. */
function steps(keep = new Map<string, unknown>(), breakAt?: string) {
  const names: string[] = [];
  const step: Steps = {
    async do(name, { retries }, work) {
      if (keep.has(name)) return keep.get(name) as never;
      if (name === breakAt) throw Object.assign(new Error('restart'), { restart: true });
      names.push(name);
      for (let attempt = 1; ; attempt++) {
        try {
          const value = await work({ attempt });
          keep.set(name, value);
          return value;
        } catch (err) {
          if (attempt > retries.limit) throw err;
        }
      }
    },
    sleep: async () => {},
  };
  return { step, names, keep };
}
const job = { documentId: 'a' };

test('a document is sent, asked for until it is ready, saved and forgotten', async () => {
  const { w, env } = world([[{ state: 'waiting' }, { state: 'working' }, DONE]]);
  const { step, names } = steps();
  await runJob(env, job, step);
  assert.deepEqual(names, ['send 1', 'ask 1', 'ask 2', 'ask 3', 'work', 'forget']);
  assert.deepEqual(w.log, ['send', 'waiting', 'working', 'done', 'done', 'forget job-1']);
  assert.equal(w.doc!.status, 'done');
});

test('a run that is interrupted goes on with the same job', async () => {
  const { w, env } = world([[{ state: 'working' }, DONE]]);
  const { step, keep } = steps(undefined, 'work');
  await assert.rejects(runJob(env, job, step), /restart/);
  await runJob(env, job, steps(keep).step);
  assert.equal(w.log.filter((x) => x === 'send').length, 1, 'the file is not read twice');
  assert.equal(w.doc!.status, 'done');
});

test('a failure that may pass gets one more try; one that will not is told at once', async () => {
  const passing = world([[{ state: 'failed', error: 'unavailable' }], [DONE]]);
  await runJob(passing.env, job, steps().step);
  assert.deepEqual([passing.w.jobs, passing.w.doc!.status], [2, 'done']);

  const lasting = world([[{ state: 'failed', error: 'unavailable' }], [{ state: 'failed', error: 'failed' }]]);
  await runJob(lasting.env, job, steps().step);
  assert.deepEqual([lasting.w.jobs, lasting.w.doc!.status], [2, 'failed']);
  assert.match(String(lasting.w.doc!.error), /could not read this document/);

  const broken = world([[{ state: 'failed', error: 'unreadable' }]]);
  await runJob(broken.env, job, steps().step);
  assert.deepEqual([broken.w.jobs, broken.w.doc!.status], [1, 'failed']);
  assert.match(String(broken.w.doc!.error), /damaged or protected/);
});

test('a short outage is waited out, a long one is recorded as a failure', async () => {
  const short = world([[DONE]], { sendFails: 2 });
  await runJob(short.env, job, steps().step);
  assert.equal(short.w.doc!.status, 'done');

  const long = world([[DONE]], { sendFails: 99 });
  await runJob(long.env, job, steps().step);
  assert.equal(long.w.doc!.status, 'failed');
});

test('a document deleted meanwhile leaves nothing at document-intelligence', async () => {
  const { w, env } = world([[{ state: 'working' }, DONE]]);
  const { step } = steps();
  await runJob(env, job, { ...step, sleep: async () => { w.doc = null; } });
  assert.equal(w.log.at(-1), 'forget job-1');
  assert.equal(w.doc, null);
});

test('a finished document is not read again', async () => {
  const { w, env } = world([], { status: 'done' });
  await runJob(env, job, steps().step);
  assert.deepEqual(w.log, []);
});

test('the run asks for hours, but gives up before the document counts as stuck', () => {
  const hours = Array.from({ length: 600 }, (_, i) => pause(i + 1)).reduce((a, b) => a + b) / 3_600_000;
  assert.ok(hours > 4 && hours < 5.5, `${hours} hours`);
  assert.equal(JOB_STEP.retries.limit, 3);
});
