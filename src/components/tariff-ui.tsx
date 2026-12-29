import { CircleAlert, CircleCheck, History, LoaderCircle, PencilLine, type LucideIcon } from 'lucide-react';
import type { InputHTMLAttributes } from 'react';
import type { TariffStatus } from '../../shared/types.ts';
import { Chip, type Tone } from './ui.tsx';

const STATUS: Record<TariffStatus, { tone: Tone; icon: LucideIcon; text: string; spin?: boolean }> = {
  reading: { tone: 'brand', icon: LoaderCircle, text: 'Reading', spin: true },
  draft: { tone: 'warn', icon: PencilLine, text: 'To review' },
  approved: { tone: 'good', icon: CircleCheck, text: 'Approved' },
  replaced: { tone: 'plum', icon: History, text: 'Replaced' },
  rejected: { tone: 'bad', icon: CircleAlert, text: 'Rejected' },
  failed: { tone: 'bad', icon: CircleAlert, text: 'Failed' },
};

export function TariffChip({ status }: { status: TariffStatus }) {
  const { text, ...chip } = STATUS[status];
  return <Chip {...chip}>{text}</Chip>;
}

export function Field({ label, className = '', ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={`block text-sm text-muted ${className}`}>{label}
      <input {...input} className="mt-1 block h-11 w-full rounded-2xl border border-line bg-canvas px-3 text-base text-ink" />
    </label>
  );
}
