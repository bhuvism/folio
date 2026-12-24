export type Status = 'queued' | 'processing' | 'done' | 'failed';

export interface User { id: string; email: string; name: string }

export interface AppConfig {
  accessSignIn: boolean;
  googleClientId: string;
  devLogin: boolean;
  maxFileMb: number;
  dailyUploads: number;
  retentionDays: number;
}

/** Everything on a document as printed, with the page each part came from. */
export interface Content {
  details: { page: number; label: string; value: string }[];
  tables: { page: number; title: string; columns: string[]; rows: string[][] }[];
  notes: { page: number; text: string }[];
}

/** Same shape as a document-intelligence segment, so its output can be stored as is. */
export interface Segment {
  type: string;
  pages: [first: number, last: number];
  confidence: number;
  needsReview: boolean;
  reviewReasons: string[];
  title?: string;
  fields?: Record<string, { value: unknown; confidence: number | null }>;
  /** Missing on results from before everything was read, and on types that opt out. */
  content?: Content;
}

export interface Analysis { sample: boolean; pageCount: number; segments: Segment[] }

export interface DocumentSummary {
  id: string;
  name: string;
  size: number;
  status: Status;
  error: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface DocumentDetail extends DocumentSummary { result: Analysis | null }
