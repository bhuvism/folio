export type Status = 'queued' | 'processing' | 'done' | 'failed';

export type TariffRole = 'upload' | 'approve';
/** `tariffs` is only there for members of the tariff team. */
export interface User { id: string; email: string; name: string; tariffs?: TariffRole[]; /** May check claims against tariffs. */ claims?: true }

export type TariffStatus = 'reading' | 'draft' | 'failed' | 'approved' | 'replaced' | 'rejected';

export interface TariffSummary {
  id: string; status: TariffStatus; insurer: string; tpa: string; network: string; hospital: string; reference: string;
  /** YYYY-MM-DD. `endsOn` is earlier than `validTo` where a newer version took over. */
  validFrom: string | null; validTo: string | null; endsOn: string | null;
  version: number | null; fileName: string; uploadedBy: string; uploadedAt: number; error: string | null;
}

/** `amount` is in paise; null where the rate is not a number and `amountText` says what it is. */
export interface Rate {
  id: string; section: string; code: string; name: string; room: string; unit: string; amount: number | null; amountText: string;
  stay: string; includes: string; source: string; problem: string | null;
}
export interface Rule { id: string; kind: string; value: string; text: string; source: string }

export interface TariffDetail extends TariffSummary {
  revision: number; warnings: string[]; approvedBy: string | null; approvedAt: number | null; fileSha256: string;
  rates: Rate[]; rules: Rule[];
  history: { at: number; actor: string; action: string; detail: string }[];
  /** What the signed-in person may do, and what approving would do to other versions. */
  canEdit: boolean; canApprove: boolean; whyNot: string | null; effect: string | null;
}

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

/** All amounts are in paise; null where no page gives one. */
export type AmountKey = 'bill' | 'nonMedical' | 'providerDiscount' | 'mouDiscount' | 'copay' | 'patientPaid' | 'approved' | 'tds' | 'paid';
export type ClaimAmounts = Record<AmountKey, number | null>;
export interface BillLine { id: string; page: number | null; name: string; quantity: number | null; amount: number }
export interface Deduction { name: string; amount: number; reason: string; page: number }

/** What a person confirms before a claim is checked. */
export interface ClaimReview {
  number: string; patient: string; admitted: string; discharged: string; reference: string; paidOn: string;
  tariffId: string; room: string;
  amounts: ClaimAmounts; lines: BillLine[]; deductions: Deduction[];
}

/** 'reading' until both files are read; 'review' waits for the person; 'checking' compares with the tariff. */
export type ClaimStatus = 'reading' | 'review' | 'checking' | 'done' | 'failed';
export interface ClaimListItem {
  id: string; status: ClaimStatus; error: string | null; billName: string;
  /** Null until the letter is added; the bill's own name if one file holds both. */
  letterName: string | null; createdAt: number; expiresAt: number; number: string | null; patient: string | null; verdict: Verdict | null;
}

/** An approved tariff that applied on a claim's admission date. */
export interface ClaimTariff { id: string; version: number; insurer: string; tpa: string; network: string; hospital: string; validFrom: string; endsOn: string; rooms: string[] }

/** The model's answer for one bill line; `section` and `name` point at an item of the tariff. */
export interface ItemMatch {
  section: string; name: string; covered: boolean; sure: boolean;
  /** Further items that the same line names: "Room rent & nursing" where the tariff prices them apart. */
  also?: { section: string; name: string }[];
  /** The item covers more than this line: "Nursing" where the tariff has "Room rent incl. nursing". */
  part?: boolean;
}
export interface ClaimMatches { lines: Record<string, ItemMatch>; discounts: { rule: string; percent: number; sections: string[]; sure: boolean }[] }
/**
 * A person's decision on a line: a rate's id, the amount as billed, part of a package, or the
 * `sum` of the items it combines. Where lines share a rate, `one:<id>` is one rate for all of
 * them together and `own:<id>` is the full rate for each.
 */
export type LineChoice = 'billed' | 'covered' | 'sum' | (string & {});

export type LineStatus = 'match' | 'above' | 'below' | 'covered' | 'billed' | 'invoice' | 'unsure' | 'none';
export interface CheckedLine extends BillLine {
  status: LineStatus;
  /** The agreed rate it was compared with, or the one suggested where that is unsure. */
  rate: Pick<Rate, 'id' | 'code' | 'name' | 'room' | 'unit' | 'amount' | 'amountText'> | null;
  /** For the whole quantity. Null where there is no agreed amount. */
  agreed: number | null;
  /** What the payer owes for this line before discounts. Null while undecided. */
  payable: number | null;
  discount: number; note: string; chosen: boolean; deducted: Deduction | null;
  /** How much more the payer took off this line than the tariff supports. */
  excess: number;
  /** Agreed items that this one line combines, and their sum for the whole quantity (null if one has no amount). */
  combines?: { names: string[]; agreed: number | null };
  /** All lines, this one included, that point to one agreed rate. */
  shares?: string[];
}

export type Verdict = 'balanced' | 'short' | 'over' | 'cannot';
export interface ClaimResult {
  verdict: Verdict;
  /** What the payer approved less what the tariff gives. Provisional while the verdict is 'cannot'. */
  gap: number | null;
  /** Why it cannot be decided yet. */
  open: string[];
  payable: number;
  /** What the tariff takes off the bill: amounts above its rates, and parts of a package. */
  cut: number;
  discount: number; expected: number; approved: number | null;
  lines: CheckedLine[]; checks: { ok: boolean; text: string }[]; notes: string[];
}

export interface ClaimDetail extends ClaimListItem {
  /** What was read, in the order the pages are counted: the bill, then the letter. */
  bill: Analysis | null; letter: Analysis | null;
  review: ClaimReview | null; readingChecks: { ok: boolean; text: string; pages: number[] }[];
  tariff: ClaimTariff | null; result: ClaimResult | null;
  /** The rates a person may choose from for a line. */
  rates: Pick<Rate, 'id' | 'section' | 'code' | 'name' | 'room' | 'amount' | 'amountText'>[];
}
