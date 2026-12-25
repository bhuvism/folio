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

export type Level = 'attention' | 'borderline' | 'normal';
export type BodyArea =
  | 'thyroid' | 'heart' | 'lungs' | 'liver' | 'kidneys' | 'sugar' | 'digestion' | 'blood' | 'infection' | 'bones' | 'hormones' | 'general';

export type HealthTopic =
  | 'hemoglobin' | 'iron' | 'b12_folate' | 'white_cells' | 'platelets' | 'blood_count' | 'cholesterol' | 'hdl' | 'triglycerides' | 'glucose'
  | 'liver_enzymes' | 'bilirubin' | 'blood_protein' | 'kidney' | 'uric_acid' | 'urine_protein' | 'urine' | 'sodium' | 'potassium' | 'electrolytes'
  | 'tsh' | 'thyroid_hormones' | 'vitamin_d' | 'calcium' | 'inflammation' | 'esr' | 'prolactin' | 'psa' | 'other';

/** A result against the range printed next to it. `table` and `row` are positions in `Content.tables`. */
export interface Comparison {
  table: number;
  row: number;
  test: string;
  result: string;
  unit: string;
  reference: string;
  low?: number;
  high?: number;
  outcome: 'within' | 'below' | 'above' | 'differs' | 'no_reference' | 'check';
  assumesNotPregnant?: true;
  /** The result as one number, where it is one. */
  value?: number;
  /** Missing if it could not be compared, and on results from before summaries. */
  level?: Level;
  /** Borderline only because it is within the range but close to a limit. */
  close?: true;
  area?: BodyArea;
  topic?: HealthTopic;
}

export interface DocumentInsights {
  kind: 'document';
  summary: string;
  /** `date` is YYYY-MM-DD; `printed` is how the document writes it. */
  dates: { label: string; date: string; printed: string; role: 'deadline' | 'expiry' | 'other' }[];
  amounts: { label: string; value: string }[];
  actions: string[];
  /** Only the first part of a long document was used. */
  partial?: true;
}

export interface ResumeInsights {
  kind: 'resume';
  verdict: 'strong' | 'good' | 'needs_work';
  summary: string;
  months: number | null;
  level: 'early' | 'mid' | 'senior';
  /** Months as YYYY-MM; no `end` means the job goes on. */
  roles: { title: string; start: string; end?: string }[];
  strengths: { point: string; quote: string }[];
  improvements: { point: string; quote?: string; rewrite?: string }[];
  search: { titles: string[]; skills: string[]; country?: string };
  partial?: true;
}

/** An open job from Himalayas, with the resume's skills that it mentions. */
export interface Job { title: string; company: string; url: string; level: string; places: string[]; skills: string[] }

/** Same shape as a document-intelligence segment, so its output can be stored as is. */
export interface Segment {
  type: string;
  pages: [first: number, last: number];
  confidence: number;
  needsReview: boolean;
  reviewReasons: string[];
  /** What the document is, where its type is "other" or unsure. */
  name?: string;
  title?: string;
  fields?: Record<string, { value: unknown; confidence: number | null }>;
  /** Missing on results from before everything was read, and on types that opt out. */
  content?: Content;
  comparisons?: Comparison[];
  insights?: DocumentInsights | ResumeInsights;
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
