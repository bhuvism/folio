// npm run testcopy:setup: puts the test copy on Cloudflare, with its own data. Safe to repeat.
// Uses your `wrangler login`. Needs document-intelligence-test: npm run loadtest:setup in document-intelligence.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const file = new URL('../.env.testcopy', import.meta.url);
const secret = (existsSync(file) && parseEnv(readFileSync(file, 'utf8')).TEST_COPY_SECRET) || randomBytes(32).toString('hex');
const COPY = ['-c', 'wrangler.test.jsonc'];

step('1/5 Its places for files');
const buckets = await wrangler(['r2', 'bucket', 'list'], undefined, true);
for (const name of ['folio-test-uploads', 'folio-test-tariffs']) {
  if (new RegExp(`^name:\\s+${name}\\s*$`, 'm').test(buckets)) console.log(`${name}: already there`);
  else await wrangler(['r2', 'bucket', 'create', name]);
}
step('2/5 The test copy');
await run('npm', ['run', 'build']);
const output = await wrangler(['deploy', ...COPY]);
step('3/5 Its tables');
for (const db of ['DB', 'TARIFFS_DB']) await wrangler(['d1', 'migrations', 'apply', db, '--remote', ...COPY]);
step('4/5 The user of the smoke test');
await wrangler(['d1', 'execute', 'DB', '--remote', '--yes', ...COPY, '--command',
  `INSERT OR IGNORE INTO users (id, subject, email, name, created_at) VALUES ('smoke-test', 'smoke:test', 'smoke@example.com', 'Smoke Test', 0)`]);
step('5/5 Its secret');
await wrangler(['secret', 'bulk', ...COPY], JSON.stringify({ SESSION_SECRET: secret }));

const url = output.match(/https:\/\/folio-portal-test\.[\w.-]+\.workers\.dev/)?.[0];
if (!url) fail('Deployed, but wrangler named no workers.dev address. Is workers.dev switched on for this account?');
writeFileSync(file, `TEST_COPY_URL=${url}\nTEST_COPY_SECRET=${secret}\n`, { mode: 0o600 });
console.log('\nReady. Its address and secret are in .env.testcopy. Try: npm run smoke');

function step(title) {
  console.log(`\n=== ${title}`);
}

function wrangler(args, input, quiet) {
  return run('npx', ['wrangler', ...args, '--env-file', '/dev/null'], input, quiet);
}

function run(command, args, input, quiet = false) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: [input ? 'pipe' : 'inherit', 'pipe', 'inherit'] });
    let seen = '';
    child.stdout.on('data', (data) => {
      seen += data;
      if (!quiet) process.stdout.write(data);
    });
    if (input) child.stdin.end(input);
    child.on('close', (code) => (code === 0 ? resolve(seen) : fail(`\nStopped: ${command} ${args[0]} did not succeed. It is safe to run this again.`)));
  });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
