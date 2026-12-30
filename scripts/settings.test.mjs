import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { useBundle } from './use-bundle.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// Takes out the comments, but not a // inside a text such as "https://".
const parse = (text) => JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/.*/g, '$1'));
const live = parse(read('wrangler.jsonc'));
const copy = parse(read('wrangler.test.jsonc'));

/** Everything a config names that holds data or does work. */
const places = (c) => [
  c.name, c.vars.FILES_BUCKET,
  ...c.d1_databases.flatMap((d) => [d.database_name, d.database_id]),
  ...c.r2_buckets.map((b) => b.bucket_name),
  ...c.workflows.map((w) => w.name),
  ...c.services.map((s) => s.service),
  ...(c.routes ?? []).map((r) => r.pattern),
].filter(Boolean);

test('the test copy shares no data and no service with the live one', () => {
  const used = new Set(places(live));
  assert.deepEqual(places(copy).filter((place) => used.has(place)), []);
});

test('nobody can sign in to the test copy, and it uses no AI', () => {
  const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, GOOGLE_SIGN_IN, DEV_LOGIN, ANALYZER } = copy.vars;
  assert.deepEqual({ ACCESS_TEAM_DOMAIN, ACCESS_AUD, GOOGLE_SIGN_IN, DEV_LOGIN, ANALYZER },
    { ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '', GOOGLE_SIGN_IN: 'false', DEV_LOGIN: undefined, ANALYZER: 'sample' });
});

test('apart from that, both have the same settings', () => {
  const bindings = (c) => new Set(['d1_databases', 'r2_buckets', 'workflows', 'services'].flatMap((kind) => c[kind].map((b) => b.binding)));
  const rest = (c) => {
    const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, GOOGLE_CLIENT_ID, ANALYZER, FILES_BUCKET, ...vars } = c.vars;
    return { vars, assets: c.assets, triggers: c.triggers, version: c.version_metadata, date: c.compatibility_date, flags: c.compatibility_flags, props: c.services[0].props };
  };
  assert.deepEqual(rest(copy), rest(live));
  assert.deepEqual([...bindings(live)].filter((b) => !bindings(copy).has(b) && b !== 'folio_tariffs'), []); // that one is not used
});

for (const file of ['wrangler.jsonc', 'wrangler.test.jsonc']) {
  test(`${file} can be deployed with a finished bundle`, () => {
    const { main, no_bundle, ...bundled } = parse(useBundle(read(file), 'bundle/main.js'));
    assert.deepEqual({ main, no_bundle }, { main: 'bundle/main.js', no_bundle: true });
    const { main: _, ...original } = parse(read(file));
    assert.deepEqual(bundled, original);
  });
}
