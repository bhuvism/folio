export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  FILES_BUCKET: string; // the name of the bucket behind FILES
  JOBS: Queue<Job>;
  INTELLIGENCE: Fetcher;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  GOOGLE_SIGN_IN: string;
  GOOGLE_CLIENT_ID: string;
  ANALYZER: string;
  MAX_FILE_MB: string;
  USER_DAILY_UPLOADS: string;
  GLOBAL_DAILY_UPLOADS: string;
  RETENTION_DAYS: string;
  SESSION_SECRET?: string;
  DEV_LOGIN?: string;
  /** Optional: a free key raises the job search's limits. */
  HIMALAYAS_API_KEY?: string;
}

export interface Job { documentId: string }
