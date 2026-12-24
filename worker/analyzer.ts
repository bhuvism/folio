import type { Analysis } from '../shared/types.ts';
import type { Env } from './env.ts';

/** Trying again cannot help. The message is shown to the user. */
export class FinalError extends Error {}

const FINAL: Record<string, string> = {
  not_found: 'This file is no longer available. Please upload it again.',
  unreadable: 'We could not open this file. It may be damaged or protected by a password.',
  too_many_pages: 'This document has too many pages. Please split it and upload the parts.',
  quota: 'We have reached today’s limit for reading documents. Please upload it again tomorrow.',
};

/**
 * Turns a file into results. "sample" returns made-up ones; "document-intelligence"
 * tells that Worker, over a private service binding, which file in R2 to read.
 */
export async function analyze(key: string, env: Pick<Env, 'ANALYZER' | 'INTELLIGENCE' | 'FILES_BUCKET'>): Promise<Analysis> {
  if (env.ANALYZER === 'sample') {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return SAMPLE;
  }
  if (env.ANALYZER !== 'document-intelligence') throw new Error(`unknown ANALYZER "${env.ANALYZER}"`);

  const res = await env.INTELLIGENCE.fetch('https://document-intelligence/analyze/object', {
    method: 'POST',
    body: JSON.stringify({ bucket: env.FILES_BUCKET, key }),
  });
  if (res.ok) {
    const { pageCount, segments } = await res.json<Omit<Analysis, 'sample'>>();
    return { sample: false, pageCount, segments };
  }
  const { error = 'unknown' } = await res.json<{ error?: string }>().catch(() => ({ error: 'unknown' }));
  if (FINAL[error]) throw new FinalError(FINAL[error]);
  throw new Error(`document-intelligence: HTTP ${res.status} ${error}`);
}

const f = (value: unknown, confidence: number | null) => ({ value, confidence });

const SAMPLE: Analysis = {
  sample: true,
  pageCount: 7,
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
      type: 'lab_report', title: 'Sample Diagnostics', pages: [6, 6], confidence: 0.98, needsReview: true,
      reviewReasons: ['page 6, table row 2: the mark does not match the range'],
      fields: { patient_name: f('Asha Example', 0.97), lab_number: f('SMP-20931', 0.95) },
      content: {
        details: [
          { page: 6, label: 'Patient Name', value: 'Asha Example' }, { page: 6, label: 'Age / Sex', value: '42 Y / Female' },
          { page: 6, label: 'Referred By', value: 'Dr. R. Sample' },
        ],
        tables: [{
          page: 6, title: 'Haematology', columns: ['Test', 'Result', 'Unit', 'Reference range', 'Flag'],
          rows: [['Haemoglobin', '10.8', 'g/dL', '12.0 - 15.0', 'L'], ['Total WBC count', '11.9', '10^3/uL', '4.0 - 10.0', ''], ['Platelet count', '268', '10^3/uL', '150 - 410', '']],
        }],
        notes: [{ page: 6, text: 'Verified by: Dr. S. Placeholder, MD Pathology' }],
      },
    },
    {
      type: 'kyc', pages: [7, 7], confidence: 0.58, needsReview: true,
      reviewReasons: ['page 7: low confidence (0.58 kyc)'],
      fields: { full_name: f('Asha Example', 0.71) },
    },
  ],
};
