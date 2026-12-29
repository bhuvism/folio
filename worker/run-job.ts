import { forgetJob, jobState, sendFile } from './analyzer.ts';
import type { Env, Job } from './env.ts';
import { attemptJob, fileToRead, JOB_STEP } from './index.ts';

/** The parts of a Workflow's step that are used here. */
export interface Steps {
  do<T extends string | boolean | null | void>(name: string, config: typeof JOB_STEP | typeof SHORT_STEP, work: (ctx: { attempt: number }) => Promise<T>): Promise<T>;
  sleep(name: string, ms: number): Promise<void>;
}

/** A single question to document-intelligence; it answers at once. */
const SHORT_STEP = { retries: { limit: 5, delay: '5 seconds', backoff: 'exponential' }, timeout: '1 minute' } as const;
/** Hours of asking, but less than the six after which a document counts as stuck. */
const MAX_ASKS = 600;
const SENDS = 2;

/** The shortest files take about ten seconds; after that, less and less often. */
export const pause = (ask: number): number => (ask === 1 ? 10_000 : ask <= 24 ? 5_000 : ask <= 60 ? 15_000 : 30_000);

/**
 * One piece of background work. If it starts with a file, document-intelligence is asked to read
 * it and gives a job ID; the run sleeps and asks until that job has ended. No connection stays
 * open meanwhile, and a run that is interrupted goes on with the same job.
 */
export async function runJob(env: Env, job: Job, step: Steps): Promise<void> {
  const reading = await readFile(env, job, step);
  await step.do('work', JOB_STEP, (ctx) => attemptJob(env, job, ctx.attempt, reading));
  if (!reading) return;
  await step.do('forget', SHORT_STEP, () => forgetJob(reading, env))
    .catch((err: Error) => console.error(`${err.message}; it goes by itself after a day`));
}

/** The ended job, or null: then "work" finds out what that means and records it. */
async function readFile(env: Env, job: Job, step: Steps): Promise<string | null> {
  let reading: string | null = null;
  try {
    for (let send = 1, ask = 1; send <= SENDS; send++) {
      reading = await step.do(`send ${send}`, SHORT_STEP, async () => {
        const key = await fileToRead(env, job);
        return key && sendFile(key, env);
      });
      if (!reading) return null;
      const id = reading;
      let state = 'busy';
      for (; state === 'busy' && ask <= MAX_ASKS; ask++) {
        await step.sleep(`wait ${ask}`, pause(ask));
        state = await step.do(`ask ${ask}`, SHORT_STEP, () => jobState(id, env));
      }
      if (state !== 'again') break;
      console.error(`job ${id} failed${send < SENDS ? ', sending the file once more' : ''}`);
    }
  } catch (err) {
    console.error(`reading: ${(err as Error).message}`);
  }
  return reading;
}
