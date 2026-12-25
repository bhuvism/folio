import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findJobs, rank } from './jobs.ts';

const NOW = 1_800_000_000_000;
const job = (title: string, over: object = {}) => ({
  title, companyName: 'Example', seniority: ['Mid-level'], locationRestrictions: ['India'], description: '<p>Go and Kafka</p>',
  expiryDate: NOW / 1000 + 1000, applicationLink: `https://himalayas.app/jobs/${encodeURIComponent(title)}?utm_source=api`, ...over,
});
const search = { titles: ['Backend Engineer'], skills: ['Go', 'Kafka', 'C'], country: 'IN' };

test('ranks jobs by role, skills and level, and drops the rest', () => {
  const jobs = rank([
    job('Backend Engineer', { description: 'You will go far' }),
    job('Backend Engineer (Go)'),
    job('Backend Engineer (Go)'),
    job('Nurse'),
    job('Backend Engineer II', { expiryDate: 1 }),
    job('Backend Engineer III', { applicationLink: 'https://evil.example/himalayas.app' }),
  ], { search, level: 'mid' }, NOW);
  assert.deepEqual(jobs.map((j) => [j.title, j.skills]), [['Backend Engineer (Go)', ['Go', 'Kafka']], ['Backend Engineer', []]]);
  assert.equal(rank([job('Backend Engineer', { seniority: ['Senior'] })], { search, level: 'early' }, NOW).length, 0);
});

test('tells the job service only a title and a country', async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url);
    return Response.json({ jobs: [job('Backend Engineer')] });
  });
  const resume = { kind: 'resume', verdict: 'good', summary: '', months: 50, level: 'mid', roles: [], strengths: [], improvements: [], search } as const;
  assert.equal((await findJobs(structuredClone(resume) as never, undefined, NOW)).length, 1);
  assert.deepEqual(urls, ['https://himalayas.app/jobs/api/search?q=Backend+Engineer&limit=20&country=IN']);
});
