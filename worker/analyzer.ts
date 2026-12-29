import type { Analysis } from '../shared/types.ts';
import sampleBill from '../src/fixtures/example-bill.json' with { type: 'json' };
import sampleLetter from '../src/fixtures/example-letter-short.json' with { type: 'json' };
import type { Env } from './env.ts';

/** Trying again cannot help. The message is shown to the user. */
export class FinalError extends Error {}

const FINAL: Record<string, string> = {
  not_found: 'This file is no longer available. Please upload it again.',
  unreadable: 'We could not open this file. It may be damaged or protected by a password.',
  too_many_pages: 'This document has too many pages. Please split it and upload the parts.',
  quota: 'We have reached today’s limit for reading documents. Please upload it again tomorrow.',
};

const JOBS = 'https://document-intelligence/jobs';
type Service = Pick<Env, 'ANALYZER' | 'INTELLIGENCE' | 'FILES_BUCKET'>;

/**
 * Asks document-intelligence, over a private service binding, to read a file in R2. Answers at
 * once with a job ID. Asking again for the same file gives the same job, unless it failed.
 */
export async function sendFile(key: string, env: Service): Promise<string> {
  const { job } = await call<{ job: string }>(env, `${JOBS}/object`, { method: 'POST', body: JSON.stringify({ bucket: env.FILES_BUCKET, key }) });
  return job;
}

/** "again": it failed for a reason that may pass, so the file is worth sending once more. */
export async function jobState(job: string, env: Service): Promise<'busy' | 'ended' | 'again'> {
  const { state, error = '' } = await call<JobReply>(env, `${JOBS}/${job}`);
  if (state === 'failed') return FINAL[error] ? 'ended' : 'again';
  return state === 'done' ? 'ended' : 'busy';
}

/** The results of a job that has ended. "sample" as ANALYZER returns made-up ones for any file. */
export async function takeResult(key: string, job: string | null, env: Service): Promise<Analysis> {
  if (env.ANALYZER === 'sample') {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    if (key.startsWith('claims/')) return { ...(key.endsWith('/bill') ? sampleBill : sampleLetter) as unknown as Omit<Analysis, 'sample'>, sample: true };
    return SAMPLE;
  }
  if (env.ANALYZER !== 'document-intelligence') throw new Error(`unknown ANALYZER "${env.ANALYZER}"`);
  if (!job) throw new Error('the file could not be sent');

  const { state, error = 'unknown', result } = await call<JobReply>(env, `${JOBS}/${job}`);
  if (result) return { sample: false, pageCount: result.pageCount, segments: result.segments };
  if (FINAL[error]) throw new FinalError(FINAL[error]);
  throw new Error(`document-intelligence: job ${job} ${state} ${error}`);
}

/** Folio has its own copy by now, or the user deleted the document: nothing stays behind there. */
export async function forgetJob(job: string, env: Service): Promise<void> {
  const res = await env.INTELLIGENCE.fetch(`${JOBS}/${job}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`document-intelligence: job ${job} not deleted, HTTP ${res.status}`);
}

interface JobReply { state: 'waiting' | 'working' | 'done' | 'failed'; error?: string; result?: Omit<Analysis, 'sample'> }

async function call<T>(env: Service, url: string, init?: RequestInit): Promise<T> {
  const res = await env.INTELLIGENCE.fetch(url, init);
  if (res.ok) return res.json<T>();
  const { error = 'unknown' } = await res.json<{ error?: string }>().catch(() => ({ error: 'unknown' }));
  throw new Error(`document-intelligence: HTTP ${res.status} ${error}`);
}

const f = (value: unknown, confidence: number | null) => ({ value, confidence });

const SAMPLE: Analysis = {
  sample: true,
  pageCount: 9,
  segments: [
    {
      type: 'approval_letter', pages: [1, 2], confidence: 0.97, needsReview: false, reviewReasons: [],
      fields: {
        claim_number: f('SAMPLE-0001', 0.98), patient_name: f('Asha Example', 0.96),
        approved_amount: f('₹ 84,500', 0.94), approval_date: f('2026-11-12', 0.91),
      },
    },
    {
      type: 'discharge_summary', pages: [3, 5], confidence: 0.92, needsReview: false, reviewReasons: [],
      fields: {
        patient_name: f('Asha Example', 0.95), hospital_name: f('Sample City Hospital', 0.93),
        admission_date: f('2026-11-08', 0.9), discharge_date: f('2026-11-11', 0.62), diagnosis: f(null, null),
      },
    },
    {
      type: 'lab_report', title: 'Sample Diagnostics', pages: [6, 6], confidence: 0.98, needsReview: false, reviewReasons: [],
      fields: { patient_name: f('Asha Example', 0.97), lab_number: f('SMP-20931', 0.95) },
      content: {
        details: [
          { page: 6, label: 'Patient Name', value: 'Asha Example' }, { page: 6, label: 'Age / Sex', value: '42 Y / Female' },
          { page: 6, label: 'Referred By', value: 'Dr. R. Sample' },
        ],
        tables: [{
          page: 6, title: 'Results', columns: ['Test', 'Result', 'Unit', 'Reference range', 'Flag'],
          rows: [
            ['Haemoglobin', '10.8', 'g/dL', '12.0 - 15.0', 'L'],
            ['Total cholesterol', '212', 'mg/dL', 'Desirable: < 200; Borderline: 200 - 239', ''],
            ['HbA1c', '6.4', '%', '< 5.7', 'H'],
            ['Vitamin D', '14.2', 'ng/mL', '30 - 100', 'L'],
            ['TSH', '3.1', 'uIU/mL', '0.35 - 4.94', ''],
            ['Creatinine', '0.8', 'mg/dL', '0.5 - 1.1', ''],
            ['ALT (SGPT)', '34', 'U/L', '0 - 35', ''],
            ['Platelet count', '268', '10^3/uL', '150 - 410', ''],
          ],
        }],
        notes: [{ page: 6, text: 'Verified by: Dr. S. Placeholder, MD Pathology' }],
      },
      comparisons: [
        { table: 0, row: 0, test: 'Haemoglobin', result: '10.8', unit: 'g/dL', reference: '12.0 - 15.0', value: 10.8, low: 12, high: 15, outcome: 'below', level: 'attention', area: 'blood', topic: 'hemoglobin' },
        { table: 0, row: 1, test: 'Total cholesterol', result: '212', unit: 'mg/dL', reference: 'Desirable: < 200; Borderline: 200 - 239', value: 212, high: 200, outcome: 'above', level: 'borderline', area: 'heart', topic: 'cholesterol' },
        { table: 0, row: 2, test: 'HbA1c', result: '6.4', unit: '%', reference: '< 5.7', value: 6.4, high: 5.7, outcome: 'above', level: 'attention', area: 'sugar', topic: 'glucose' },
        { table: 0, row: 3, test: 'Vitamin D', result: '14.2', unit: 'ng/mL', reference: '30 - 100', value: 14.2, low: 30, high: 100, outcome: 'below', level: 'attention', area: 'bones', topic: 'vitamin_d' },
        { table: 0, row: 4, test: 'TSH', result: '3.1', unit: 'uIU/mL', reference: '0.35 - 4.94', value: 3.1, low: 0.35, high: 4.94, outcome: 'within', level: 'normal', area: 'thyroid', topic: 'tsh' },
        { table: 0, row: 5, test: 'Creatinine', result: '0.8', unit: 'mg/dL', reference: '0.5 - 1.1', value: 0.8, low: 0.5, high: 1.1, outcome: 'within', level: 'normal', area: 'kidneys', topic: 'kidney' },
        { table: 0, row: 6, test: 'ALT (SGPT)', result: '34', unit: 'U/L', reference: '0 - 35', value: 34, low: 0, high: 35, outcome: 'within', level: 'borderline', area: 'liver', topic: 'liver_enzymes', close: true },
        { table: 0, row: 7, test: 'Platelet count', result: '268', unit: '10^3/uL', reference: '150 - 410', value: 268, low: 150, high: 410, outcome: 'within', level: 'normal', area: 'blood', topic: 'platelets' },
      ],
    },
    {
      type: 'driving_licence', pages: [7, 7], confidence: 0.96, needsReview: false, reviewReasons: [],
      fields: {
        full_name: f('Asha Example', 0.97), licence_number: f('SAMPLE-0002', 0.9), vehicle_classes: f(['LMV', 'MCWG'], 0.98),
        issue_date: f('2018-04-21', 0.92), expiry_date: f('2038-04-20', 0.94), issuing_country: f('India', 0.95),
      },
    },
    {
      type: 'resume', pages: [8, 8], confidence: 0.98, needsReview: false, reviewReasons: [],
      fields: { full_name: f('Asha Example', 0.99) },
      insights: {
        kind: 'resume', verdict: 'good', months: 78, level: 'mid',
        summary: 'Your current role shows real results. The older one only lists duties, so it hides what you did there.',
        roles: [{ title: 'Backend Engineer', start: '2022-01' }, { title: 'Software Trainee', start: '2020-07', end: '2021-12' }],
        strengths: [{ point: 'You show the effect of your work with a number.', quote: 'Cut page load time by 40% for 2 lakh users' }],
        improvements: [{ point: 'Say what you fixed and what came of it.', quote: 'Responsible for bug fixing', rewrite: 'Fixed [how many] bugs in [which product], which [what improved]' }],
        search: { titles: ['Backend Engineer'], skills: ['Node.js', 'PostgreSQL', 'AWS'], country: 'IN' },
      },
    },
    {
      type: 'other', name: 'Warranty card', pages: [9, 9], confidence: 0.9, needsReview: false, reviewReasons: [],
      insights: {
        kind: 'document', summary: 'Covers your mixer grinder for 2 years, once you register it.',
        dates: [{ label: 'Bought', date: '2026-08-15', printed: '15/08/2026', role: 'other' }, { label: 'Warranty ends', date: '2028-08-14', printed: '14/08/2028', role: 'expiry' }],
        amounts: [{ label: 'Price', value: '₹ 4,999' }], actions: ['Register it at a service centre within 30 days.'],
      },
    },
  ],
};
