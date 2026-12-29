import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FinalError, forgetJob, jobState, sendFile, takeResult } from './analyzer.ts';

const JOB = '0b6f0c52-6c0c-4b6f-9a53-0c8d1d2f7a11';
const env = (status: number, body: unknown, sent: unknown[][] = []) => ({
  ANALYZER: 'document-intelligence', FILES_BUCKET: 'uploads',
  INTELLIGENCE: { fetch: async (...args: unknown[]) => { sent.push(args); return status === 204 ? new Response(null, { status }) : Response.json(body, { status }); } },
}) as never;

test('sends the bucket and key, not the file, and gets a job ID', async () => {
  const sent: unknown[][] = [];
  assert.equal(await sendFile('doc-1', env(202, { job: JOB, state: 'waiting' }, sent)), JOB);
  assert.deepEqual(sent, [['https://document-intelligence/jobs/object', { method: 'POST', body: '{"bucket":"uploads","key":"doc-1"}' }]]);
  await assert.rejects(sendFile('doc-1', env(503, { error: 'unavailable' })), /503 unavailable/);
});

test('knows when to ask again, when to stop, and when to send again', async () => {
  const state = (body: object) => jobState(JOB, env(200, { job: JOB, ...body }));
  assert.equal(await state({ state: 'waiting' }), 'busy');
  assert.equal(await state({ state: 'working' }), 'busy');
  assert.equal(await state({ state: 'done', result: {} }), 'ended');
  assert.equal(await state({ state: 'failed', error: 'unreadable' }), 'ended');
  assert.equal(await state({ state: 'failed', error: 'unavailable' }), 'again');
});

test('passes real results on, not marked as a sample, and only some errors are final', async () => {
  const segment = { type: 'kyc', pages: [1, 1], confidence: 1, needsReview: false, reviewReasons: [] };
  const take = (body: object, status = 200) => takeResult('doc-1', JOB, env(status, body));
  assert.deepEqual(await take({ state: 'done', result: { pageCount: 1, segments: [segment], usage: {} } }), { sample: false, pageCount: 1, segments: [segment] });
  await assert.rejects(take({ state: 'failed', error: 'unreadable' }), FinalError);
  await assert.rejects(take({ state: 'failed', error: 'quota' }), FinalError);
  await assert.rejects(take({ state: 'failed', error: 'unavailable' }), (e) => !(e instanceof FinalError));
  await assert.rejects(take({ error: 'not_found' }, 404), (e) => !(e instanceof FinalError)); // the job, not the file
  await assert.rejects(takeResult('doc-1', null, env(200, {})), /could not be sent/);
});

test('a job that is already gone counts as forgotten', async () => {
  const sent: unknown[][] = [];
  await forgetJob(JOB, env(204, null, sent));
  assert.deepEqual(sent, [[`https://document-intelligence/jobs/${JOB}`, { method: 'DELETE' }]]);
  await forgetJob(JOB, env(404, { error: 'not_found' }));
  await assert.rejects(forgetJob(JOB, env(500, {})));
});
