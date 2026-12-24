import { CircleAlert, CircleCheck, Clock3, LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Status } from '../../shared/types.ts';

export type Tone = 'good' | 'warn' | 'bad' | 'brand' | 'plum';

const TONES: Record<Tone, string> = {
  good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad',
  brand: 'bg-brand-soft text-brand-strong', plum: 'bg-plum-soft text-plum',
};

export function Chip({ tone, icon: Icon, spin, children }: { tone: Tone; icon?: LucideIcon; spin?: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${TONES[tone]}`}>
      {Icon && <Icon size={15} aria-hidden className={spin ? 'animate-spin' : ''} />}
      {children}
    </span>
  );
}

const STATUS: Record<Status, { tone: Tone; icon: LucideIcon; text: string; spin?: boolean }> = {
  queued: { tone: 'plum', icon: Clock3, text: 'Waiting' },
  processing: { tone: 'brand', icon: LoaderCircle, text: 'Reading', spin: true },
  done: { tone: 'good', icon: CircleCheck, text: 'Ready' },
  failed: { tone: 'bad', icon: CircleAlert, text: 'Failed' },
};

export function StatusChip({ status }: { status: Status }) {
  const { text, ...chip } = STATUS[status];
  return <Chip {...chip}>{text}</Chip>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-bad">{children}</p> : null;
}
