import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import { Trend, Counter } from 'k6/metrics';

const BASE = 'https://folio.bhuvan.fyi';
// Another file: -e PDF=./samples/name.pdf
const file = open(__ENV.PDF || './samples/example-hospital-bill.pdf', 'b');
// check(file, { 'file loaded': (f) => f.length > 0, 'file name': (f) => f.name.length > 0 });
const headers = { Cookie: `session=${__ENV.SESSION}`, Origin: BASE };

const ready = new Trend('time_until_ready', true);
const failed = new Counter('files_not_ready');

export const options = {
  scenarios: {
    burst: { executor: 'per-vu-iterations', vus: Number(__ENV.FILES || 1), iterations: 1, maxDuration: '20m' },
  },
  thresholds: { time_until_ready: ['p(95)<120000'], files_not_ready: ['count<1'] },
};

/** Runs once, before anything is uploaded. */
export function setup() {
  if (!__ENV.SESSION) fail('k6 cannot see SESSION. Run: export SESSION');
  const res = http.get(`${BASE}/api/me`, { headers });
  if (res.status !== 200) fail(`could not check the session: HTTP ${res.status}`);
  if (!res.json('user')) fail('Folio does not accept this session. Sign in again and copy the new cookie.');
}

export default function () {
  const start = Date.now();
  const res = http.post(`${BASE}/api/documents?consent=yes&name=load-test.pdf`, file, {
    headers: { ...headers, 'Content-Type': 'application/pdf' },
  });
  if (!check(res, { 'upload accepted': (r) => r.status === 201 })) {
    console.error(`upload refused: HTTP ${res.status} ${String(res.body).slice(0, 200)}`);
    failed.add(1);
    return;
  }

  const id = res.json('id');
  const name = `file ${exec.vu.idInTest}`;
  const seconds = () => ((Date.now() - start) / 1000).toFixed(0);
  console.log(`${name}: uploaded after ${seconds()} s`);
  let started = false;
  while (Date.now() - start < 15 * 60 * 1000) {
    sleep(3);
    const r = http.get(`${BASE}/api/documents/${id}`, { headers });
    if (r.status === 401) exec.test.abort('The session ended during the test. Sign in again and copy the new cookie.');
    const status = r.status === 200 ? r.json('status') : '';
    if (status === 'processing' && !started) { started = true; console.log(`${name}: reading started after ${seconds()} s`); }
    if (status === 'done') {
      ready.add(Date.now() - start);
      console.log(`${name}: ready after ${seconds()} s`);
      return;
    }
    if (status === 'failed') break;
  }
  console.error(`${name}: not ready after ${seconds()} s`);
  failed.add(1);
}