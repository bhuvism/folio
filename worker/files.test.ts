import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanName, sniffMime } from './files.ts';

test('recognises files by content', () => {
  assert.equal(sniffMime(new TextEncoder().encode('%PDF-1.7')), 'application/pdf');
  assert.equal(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffMime(new TextEncoder().encode('<script>')), null);
  assert.equal(sniffMime(new Uint8Array()), null);
});

test('cleans display names', () => {
  assert.equal(cleanName('../a\u202Eb\n.pdf'), '.. a b .pdf');
  assert.equal(cleanName('  '), 'Untitled');
  assert.equal(cleanName('é'.repeat(200)).length, 120);
});
