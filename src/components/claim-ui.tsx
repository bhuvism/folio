import { CircleAlert, CircleCheck, CircleHelp, LoaderCircle, PencilLine, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import type { ClaimListItem, ClaimStatus, LineStatus, Verdict } from '../../shared/types.ts';
import { Chip, type Tone } from './ui.tsx';

interface Look { tone: Tone; icon: LucideIcon; text: string; spin?: boolean }

const STATUS: Record<Exclude<ClaimStatus, 'done'>, Look> = {
  reading: { tone: 'brand', icon: LoaderCircle, text: 'Reading', spin: true },
  review: { tone: 'warn', icon: PencilLine, text: 'To review' },
  checking: { tone: 'brand', icon: LoaderCircle, text: 'Checking', spin: true },
  failed: { tone: 'bad', icon: CircleAlert, text: 'Failed' },
};
export const VERDICT: Record<Verdict, Look> = {
  balanced: { tone: 'good', icon: CircleCheck, text: 'Balanced' },
  short: { tone: 'bad', icon: TrendingDown, text: 'Short' },
  over: { tone: 'plum', icon: TrendingUp, text: 'Over' },
  cannot: { tone: 'warn', icon: CircleHelp, text: 'Undecided' },
};
const LINE: Record<LineStatus, Look> = {
  match: { tone: 'good', icon: CircleCheck, text: 'Matches' },
  above: { tone: 'bad', icon: TrendingUp, text: 'Above tariff' },
  below: { tone: 'plum', icon: TrendingDown, text: 'Below tariff' },
  covered: { tone: 'bad', icon: CircleAlert, text: 'In the package' },
  billed: { tone: 'brand', icon: CircleCheck, text: 'As billed' },
  invoice: { tone: 'warn', icon: CircleHelp, text: 'Check invoice' },
  unsure: { tone: 'warn', icon: CircleHelp, text: 'Please decide' },
  none: { tone: 'warn', icon: CircleHelp, text: 'No agreed rate' },
};

export function ClaimChip({ claim }: { claim: Pick<ClaimListItem, 'status' | 'verdict'> }) {
  const { text, ...chip } = claim.status === 'done' ? VERDICT[claim.verdict ?? 'cannot'] : STATUS[claim.status];
  return <Chip {...chip}>{text}</Chip>;
}
export function LineChip({ status }: { status: LineStatus }) {
  const { text, ...chip } = LINE[status];
  return <Chip {...chip}>{text}</Chip>;
}
