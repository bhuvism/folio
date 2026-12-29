import { Check, ChevronDown, CircleCheck, Copy, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { rupees, type Claim, type ClaimRow } from '../../shared/claim.ts';
import { longDate } from '../dates.ts';

const onPages = (pages: number[]) => (pages.length ? `Page ${pages.join(', ')}` : '');

/** A claim letter as the hospital's billing fields, with what does not agree first. */
export function ClaimSummary({ claim }: { claim: Claim }) {
  const [showAgreeing, setShowAgreeing] = useState(false);
  const id = useId();
  const problems = claim.checks.filter((c) => !c.ok);
  const agreeing = claim.checks.filter((c) => c.ok);
  const facts = [claim.number && `Claim ${claim.number}`, claim.patient, claim.admitted && claim.discharged && `${longDate(claim.admitted)} to ${longDate(claim.discharged)}`].filter(Boolean);

  return (
    <section className="mt-6 rounded-card bg-surface p-6">
      <h2 className="text-2xl font-medium">
        {problems.length ? `${problems.length} ${problems.length === 1 ? 'thing' : 'things'} to check in this claim` : 'Nothing in this claim disagrees'}
      </h2>
      {facts.length > 0 && <p className="mt-1 break-words text-muted">{facts.join(' · ')}</p>}

      {problems.length > 0 && (
        <ul className="mt-4 divide-y divide-warn/15 rounded-3xl bg-warn-soft px-4 text-warn sm:px-5">
          {problems.map((c) => (
            <li key={c.text} className="flex gap-3 py-3">
              <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{c.text} <span className="text-sm whitespace-nowrap opacity-80">{onPages(c.pages)}</span></span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 rounded-3xl bg-canvas p-4 sm:p-6">
        <h3 className="text-xl font-medium">Consolidated billing</h3>
        <dl className="mt-2 divide-y divide-line">{claim.rows.map((r) => <Row key={r.key} row={r} />)}</dl>
      </div>

      {agreeing.length > 0 && (
        <div className="mt-4">
          <button type="button" aria-expanded={showAgreeing} aria-controls={id} onClick={() => setShowAgreeing(!showAgreeing)} className="flex min-h-10 w-full items-center gap-2 rounded-full bg-good-soft px-4 font-medium text-good">
            <CircleCheck size={18} aria-hidden /> {agreeing.length} {agreeing.length === 1 ? 'check agrees' : 'checks agree'}
            <ChevronDown size={18} aria-hidden className={`ml-auto transition-transform ${showAgreeing ? 'rotate-180' : ''}`} />
          </button>
          {showAgreeing && <ul id={id} className="mt-1 divide-y divide-line px-1">{agreeing.map((c) => <li key={c.text} className="py-2.5 break-words">{c.text} <span className="text-sm whitespace-nowrap text-muted">{onPages(c.pages)}</span></li>)}</ul>}
        </div>
      )}
      <p className="mt-4 text-sm text-muted">Read automatically from the printed pages, so compare the amounts with the letter before you use them. The rates are not checked against a tariff.</p>
    </section>
  );
}

function Row({ row: { key, label, amount, note, pages } }: { row: ClaimRow }) {
  const [copied, setCopied] = useState(false);
  const strong = key === 'final' || key === 'admissible';
  async function copy() {
    try {
      await navigator.clipboard.writeText((amount! / 100).toFixed(2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* the amount can still be selected by hand */ }
  }
  const small = [note, onPages(pages)].filter(Boolean).join(' · ');
  return (
    <div className={`flex items-center gap-3 py-3 ${strong ? 'font-medium' : ''}`}>
      <dt className="min-w-0 flex-1">{label}{small && <span className="block text-sm font-normal text-muted">{small}</span>}</dt>
      <dd className="flex shrink-0 items-center gap-1 text-lg tabular-nums">
        {amount === null ? <span className="pr-9 text-base font-normal text-muted">None</span> : (
          <>
            {rupees(amount)}
            <button type="button" onClick={copy} aria-label={copied ? `${label} copied` : `Copy ${label}`} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink">
              {copied ? <Check size={16} aria-hidden className="text-good" /> : <Copy size={16} aria-hidden />}
            </button>
          </>
        )}
      </dd>
    </div>
  );
}
