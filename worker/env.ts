export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  FILES_BUCKET: string; // the name of the bucket behind FILES
  /** Agreed rates: never touched by the clean-up of public uploads. */
  TARIFFS_DB: D1Database;
  TARIFF_FILES: R2Bucket;
  /** Secret. Who may use tariffs and claims: "a@x.com:upload,b@x.com:approve,c@x.com:both,d@x.com:claims". */
  TARIFF_TEAM?: string;
  JOBS: Workflow<Job>;
  INTELLIGENCE: Fetcher;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  GOOGLE_SIGN_IN: string;
  GOOGLE_CLIENT_ID: string;
  ANALYZER: string;
  MAX_FILE_MB: string;
  USER_DAILY_UPLOADS: string;
  GLOBAL_DAILY_UPLOADS: string;
  USER_DAILY_CLAIMS: string;
  RETENTION_DAYS: string;
  /** Its tag is the commit, when the pipeline has deployed it. */
  VERSION?: WorkerVersionMetadata;
  SESSION_SECRET?: string;
  DEV_LOGIN?: string;
  /** Optional: a free key raises the job search's limits. */
  HIMALAYAS_API_KEY?: string;
}

export type Job = { documentId: string } | { tariffId: string } | { claimId: string; step: 'bill' | 'letter' | 'check' };
