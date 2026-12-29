import { CircleCheck, Pencil, Printer, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { billing, rupees } from '../../shared/claim.ts';
import type { CheckedLine, ClaimDetail, LineStatus } from '../../shared/types.ts';
import { api } from '../api.ts';
import { day } from '../format.ts';
import { LineChip, VERDICT } from './claim-ui.tsx';
import { ErrorNote } from './ui.tsx';

const CARD = 'mt-6 rounded-card bg-surface p-5 sm:p-6';
const TONE = { balanced: 'bg-good-soft text-good', short: 'bg-bad-soft text-bad', over: 'bg-plum-soft text-plum', cannot: 'bg-warn-soft text-warn' };
const OPEN: LineStatus[] = ['none', 'unsure', 'invoice'];
const isOpen = (l: CheckedLine) => OPEN.includes(l.status);

export function ClaimResultView({ claim, reload, edit }: { claim: ClaimDetail; reload: () => Promise<void>; edit: () => void }) {
  const r = claim.result!;
  const { amounts } = claim.review!;
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [error, setError] = useState('');
  const open = r.lines.filter(isOpen).length;
  const unpriced = r.lines.filter((l) => l.status === 'none').length;
  const gap = r.gap ?? 0;
  const Icon = VERDICT[r.verdict].icon;

  async function decide(line: string, choice: string | null) {
    setError('');
    try {
      await api.claims.decide(claim.id, line, choice);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const title = { balanced: 'Balanced', short: `Short by ${rupees(-gap)}`, over: `Over by ${rupees(gap)}`, cannot: 'Not decided yet' }[r.verdict];
  const sentence = {
    balanced: 'The payer approved what the tariff gives.', short: 'The payer approved less than the tariff gives.', over: 'The payer approved more than the tariff gives.',
    cannot: 'Settle these first. The amounts below are provisional.',
  }[r.verdict];
  const { difference } = billing(amounts);
  const less = (v: number | null) => (v ? `− ${rupees(v)}` : '₹0');
  const rows: [string, string, string, boolean?][] = [
    ['Bill', amounts.bill === null ? 'Missing' : rupees(amounts.bill), rupees(r.lines.reduce((sum, l) => sum + l.amount, 0))],
    ['Above the tariff or in a package', difference !== null && difference < 0 ? `+ ${rupees(-difference)}` : less(difference), less(r.cut)],
    ['Non-medical', less(amounts.nonMedical), less(amounts.nonMedical)],
    ['Provider discount', less(amounts.providerDiscount), less(amounts.providerDiscount)],
    ['MOU discount', less(amounts.mouDiscount), less(r.discount)],
    ['Co-pay', less(amounts.copay), less(amounts.copay)],
    ['Payable by the insurer', r.approved === null ? 'Missing' : rupees(r.approved), rupees(r.expected), true],
  ];

  return (
    <>
      <section className={`mt-6 rounded-card p-6 ${TONE[r.verdict]}`} aria-live="polite">
        <h2 className="flex items-center gap-3 text-3xl font-medium"><Icon size={30} aria-hidden /> {title}</h2>
        <p className="mt-1">{sentence}</p>
        {r.open.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-6">{r.open.map((o) => <li key={o}>{o}</li>)}</ul>}
      </section>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {claim.tariff && <p className="min-w-0 flex-1 basis-64 text-sm text-muted">Checked against {claim.tariff.insurer}, version {claim.tariff.version} ({day(claim.tariff.validFrom)} to {day(claim.tariff.endsOn)}), for admission on {day(claim.review!.admitted)}{claim.review!.room && `, ${claim.review!.room}`}.</p>}
        <button className="btn btn-quiet h-10 px-4 print:hidden" onClick={edit}><Pencil size={16} aria-hidden /> Change the claim</button>
        <button className="btn btn-quiet h-10 px-4 print:hidden" onClick={() => window.print()}><Printer size={16} aria-hidden /> Print</button>
      </div>
      <div className="mt-4 empty:hidden"><ErrorNote>{error}</ErrorNote></div>

      <section className={CARD}>
        <h2 className="text-2xl font-medium">Side by side</h2>
        <table className="mt-3 w-full tabular-nums">
          <thead className="text-sm text-muted"><tr><th className="py-2 text-left font-normal"><span className="sr-only">Part</span></th><th className="py-2 pl-3 text-right font-normal">As settled</th><th className="py-2 pl-3 text-right font-normal">By the tariff</th></tr></thead>
          <tbody>
            {rows.map(([label, theirs, ours, strong]) => (
              <tr key={label} className={`border-t border-line ${strong ? 'text-lg font-medium' : ''}`}><th scope="row" className={`py-2.5 text-left ${strong ? '' : 'font-normal'}`}>{label}</th><td className="py-2.5 pl-3 text-right whitespace-nowrap">{theirs}</td>
                <td className={`py-2.5 pl-3 text-right whitespace-nowrap ${theirs !== ours ? 'font-medium text-bad' : ''}`}>{ours}</td></tr>
            ))}
          </tbody>
        </table>
        {(r.checks.length > 0 || r.notes.length > 0) && (
          <ul className="mt-4 space-y-2 border-t border-line pt-4">
            {r.checks.map((c) => <li key={c.text} className={`flex gap-2.5 ${c.ok ? 'text-good' : 'text-bad'}`}>{c.ok ? <CircleCheck size={18} aria-hidden className="mt-0.5 shrink-0" /> : <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />}<span>{c.text}</span></li>)}
            {r.notes.map((n) => <li key={n} className="pl-7 text-sm text-muted">{n}</li>)}
          </ul>
        )}
      </section>

      <section className={CARD}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-2xl font-medium">Line by line</h2>
          {open > 0 && <button className="btn btn-quiet h-10 px-4 print:hidden" aria-pressed={onlyOpen} onClick={() => setOnlyOpen(!onlyOpen)}>{onlyOpen ? 'Show all' : `Show the ${open} to decide`}</button>}
          {unpriced > 1 && <button className="btn btn-quiet h-10 px-4 print:hidden" onClick={() => decide('*', 'billed')}>Take all {unpriced} without a rate as billed</button>}
        </div>
        <ul className="mt-2 divide-y divide-line">
          {r.lines.filter((l) => !onlyOpen || !open || isOpen(l)).map((l) => <Line key={l.id} line={l} claim={claim} decide={(choice) => decide(l.id, choice)} />)}
        </ul>
        <p className="mt-4 text-sm text-muted">Two AI models matched each line to a rate; the amounts are calculated, not estimated by AI. If a line is matched to the wrong rate, change it.</p>
      </section>
    </>
  );
}

function Line({ line: l, claim, decide }: { line: CheckedLine; claim: ClaimDetail; decide: (choice: string | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const sections = [...new Set(claim.rates.map((r) => r.section))];
  const show = isOpen(l) || editing;
  const pick = async (value: string) => { setEditing(false); await decide(value === 'auto' ? null : value); };
  const combined = isOpen(l) && (l.combines?.agreed ?? null) !== null;
  const shared = isOpen(l) && l.shares && l.rate;
  const suggestion = !shared && isOpen(l) && l.status === 'unsure' && l.rate && claim.rates.find((r) => r.id === l.rate!.id);
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[1fr_auto]">
      <div className="min-w-0">
        <p className="font-medium break-words">{l.name}{l.quantity !== null && l.quantity !== 1 && <span className="font-normal text-muted"> × {l.quantity}</span>}</p>
        {l.rate && <p className="text-sm break-words text-muted">{l.status === 'unsure' ? 'Perhaps' : 'Tariff'}: {[l.rate.code, l.rate.name, l.rate.room].filter(Boolean).join(' · ')}{l.rate.amount !== null && ` · ${rupees(l.rate.amount)}${l.rate.unit && ` ${l.rate.unit}`}`}</p>}
        {l.note && <p className="text-sm break-words">{l.note}</p>}
        {l.discount > 0 && <p className="text-sm">The tariff’s discount takes off {rupees(l.discount)}.</p>}
        {l.deducted && <p className={`text-sm ${l.excess > 0 ? 'text-bad' : 'text-muted'}`}>The payer deducted {rupees(l.deducted.amount)}{l.deducted.reason && `: ${l.deducted.reason}`}{l.excess > 0 && `. That is ${rupees(l.excess)} more than the tariff supports.`}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:justify-end">
        <span className="text-right tabular-nums"><span className="block text-sm text-muted">Billed</span>{rupees(l.amount)}</span>
        <span className="text-right tabular-nums"><span className="block text-sm text-muted">Agreed</span>{l.agreed === null ? '–' : rupees(l.agreed)}</span>
        <span className="flex items-center gap-1 sm:w-44 sm:justify-end"><LineChip status={l.status} />{!isOpen(l) && <button className="p-2 text-muted hover:text-ink print:hidden" aria-label={`Change the match for ${l.name}`} onClick={() => setEditing(!editing)}><Pencil size={15} aria-hidden /></button>}</span>
      </div>
      {show && (
        <div className="flex flex-wrap items-center gap-2 print:hidden sm:col-span-2">
          {suggestion && <button className="btn btn-primary h-10 px-4" onClick={() => pick(suggestion.id)}>Yes, this rate</button>}
          {combined && <button className="btn btn-primary h-10 px-4" onClick={() => pick('sum')}>Yes, add them up</button>}
          {shared && <button className="btn btn-primary h-10 px-4" onClick={() => pick(`one:${shared.id}`)}>One rate for all of them</button>}
          {shared && <button className="btn h-10 border border-line bg-canvas px-4" onClick={() => pick(`own:${shared.id}`)}>Each in full</button>}
          <button className="btn h-10 border border-line bg-canvas px-4" onClick={() => pick('billed')}>Take as billed</button>
          <button className="btn h-10 border border-line bg-canvas px-4" onClick={() => pick('covered')}>Part of the package</button>
          <select aria-label={`Rate for ${l.name}`} value="" onChange={(e) => void pick(e.target.value)} className="h-10 max-w-full min-w-0 flex-1 basis-52 rounded-full border border-line bg-canvas px-4">
            <option value="" disabled>Choose another rate</option>
            {l.chosen && <option value="auto">Undo my decision</option>}
            {sections.map((s) => <optgroup key={s} label={s}>{claim.rates.filter((r) => r.section === s).map((r) => <option key={r.id} value={r.id}>{[r.code, r.name, r.room].filter(Boolean).join(' · ')} · {r.amount === null ? r.amountText : rupees(r.amount)}</option>)}</optgroup>)}
          </select>
        </div>
      )}
    </li>
  );
}
