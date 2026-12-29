import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { Env, Job } from './env.ts';
import worker from './index.ts';
import { runJob, type Steps } from './run-job.ts';

/**
 * Background work: one run per file or claim, so none waits for another to finish.
 * Cloudflare keeps what a run is given and what its steps return, so that is only ids.
 */
export class JobWorkflow extends WorkflowEntrypoint<Env, Job> {
  async run(event: Readonly<WorkflowEvent<Job>>, step: WorkflowStep): Promise<void> {
    await runJob(this.env, event.payload, step as unknown as Steps);
  }
}

export default worker;
