import type { Segment } from '../shared/types.ts';

const LABELS: Record<string, string> = {
  kyc: 'KYC document', other: 'Other document', aadhaar_card: 'Aadhaar card', pan_card: 'PAN card', voter_id: 'Voter ID', id_number: 'ID number',
  pan_number: 'PAN number',
};

export function label(id: string): string {
  const words = id.replaceAll('_', ' ');
  return LABELS[id] ?? words.charAt(0).toUpperCase() + words.slice(1);
}

export function pages([first, last]: Segment['pages']): string {
  return first === last ? `Page ${first}` : `Pages ${first}–${last}`;
}

export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const date = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function fieldText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (Array.isArray(value) && value.every((v) => typeof v !== 'object')) return value.join(', ');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
