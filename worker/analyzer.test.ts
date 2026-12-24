import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, FinalError } from './analyzer.ts';

const env = (status: number, body: unknown) =>
  ({ ANALYZER: 'document-intelligence', INTELLIGENCE: { fetch: async () => Response.json(body, { status }) } }) as never;
const file = 'doc-1';

test('passes real results on, not marked as a sample', async () => {
  const segment = { type: 'kyc', pages: [1, 1], confidence: 1, needsReview: false, reviewReasons: [] };
  assert.deepEqual(await analyze(file, env(200, { pageCount: 1, segments: [segment], usage: {} })), {
    sample: false, pageCount: 1, segments: [segment],
  });
});

test('sends the bucket and key, not the file', async () => {
  let sent: unknown[] = [];
  const INTELLIGENCE = { fetch: async (...args: unknown[]) => { sent = args; return Response.json({ pageCount: 0, segments: [] }); } };
  await analyze('doc-1', { ANALYZER: 'document-intelligence', FILES_BUCKET: 'uploads', INTELLIGENCE } as never);
  assert.deepEqual(sent, ['https://document-intelligence/analyze/object', { method: 'POST', body: '{"bucket":"uploads","key":"doc-1"}' }]);
});

test('only errors that a retry cannot fix are final', async () => {
  await assert.rejects(analyze(file, env(422, { error: 'unreadable' })), FinalError);
  await assert.rejects(analyze(file, env(429, { error: 'quota' })), FinalError);
  await assert.rejects(analyze(file, env(503, { error: 'unavailable' })), (e) => !(e instanceof FinalError));
});
