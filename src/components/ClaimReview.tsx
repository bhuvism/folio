import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { amountOf, billing, rupees } from '../../shared/claim.ts';
import { rankTariffs, roomFor } from '../../shared/compare.ts';
import type { AmountKey, ClaimAmounts, ClaimDetail, ClaimTariff } from '../../shared/types.ts';
import { api } from '../api.ts';
import { day } from '../format.ts';
import { Field } from './tariff-ui.tsx';
import { ErrorNote } from './ui.tsx';

const CARD = 'mt-6 rounded-card bg-surface p-5 sm:p-6';
const INPUT = 'h-11 rounded-2xl border bg-canvas px-3 text-base text-ink';
const KEYS: AmountKey[] = ['bill', 'nonMedical', 'providerDiscount', 'mouDiscount', 'copay', 'patientPaid', 'approved', 'tds', 'paid'];
const written = (paise: number | null) => (paise === null ? '' : rupees(paise).slice(1));
const onPage = (page: number, billPages: number) => (page <= billPages ? `bill page ${page}` : `letter page ${page - billPages}`);

interface EditLine { key: string; page: number | null; name: string; quantity: string; amount: string }

/** What was read, in the hospital's own billing fields, for a person to correct before the check. */
export function ClaimReviewForm({ claim, cancel, started }: { claim: ClaimDetail; cancel: (() => void) | null; started: () => Promise<void> }) {
  const before = claim.review!;
  const [about, setAbout] = useState({ number: before.number, patient: before.patient, admitted: before.admitted, discharged: before.discharged, reference: before.reference, paidOn: before.paidOn });
  const [money, setMoney] = useState(() => Object.fromEntries(KEYS.map((k) => [k, written(before.amounts[k])])) as Record<AmountKey, string>);
  const [lines, setLines] = useState<EditLine[]>(() => before.lines.map((l) => ({ key: l.id, page: l.page, name: l.name, quantity: l.quantity === null ? '' : String(l.quantity), amount: written(l.amount) })));
  const [tariffs, setTariffs] = useState<ClaimTariff[] | null>(null);
  const [tariffId, setTariffId] = useState(before.tariffId);
  const [room, setRoom] = useState(before.room);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const text = useMemo(() => JSON.stringify([claim.bill?.segments, claim.letter?.segments]), [claim.bill, claim.letter]);
  useEffect(() => {
    let left = false;
    setTariffs(null);
    if (!about.admitted) return;
    api.claims.tariffs(about.admitted).then((found) => {
      if (left) return;
      const { ranked, certain } = rankTariffs(text, found);
      setTariffs(ranked);
      setTariffId((now) => (ranked.some((t) => t.id === now) ? now : certain?.id ?? ''));
    }).catch((err: Error) => { if (!left) setError(err.message); });
    return () => { left = true; };
  }, [about.admitted, text]);

  const tariff = tariffs?.find((t) => t.id === tariffId);
  const rooms = tariff?.rooms ?? [];
  const billPages = claim.letter ? claim.bill?.pageCount ?? 0 : Infinity;

  const amounts = Object.fromEntries(KEYS.map((k) => [k, money[k].trim() ? amountOf(money[k]) : null])) as ClaimAmounts;
  const wrong = (value: string) => Boolean(value.trim()) && amountOf(value) === null;
  const sums = billing(amounts);
  const total = lines.reduce((sum, l) => sum + (amountOf(l.amount) ?? 0), 0);
  const problems = claim.readingChecks.filter((c) => !c.ok);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (KEYS.some((k) => wrong(money[k])) || lines.some((l) => amountOf(l.amount) === null)) return setError('Write every amount as a number, such as 1,250.50.');
    setError('');
    setBusy(true);
    try {
      await api.claims.check(claim.id, {
        ...about, tariffId, room: rooms.includes(room) ? room : '', amounts, deductions: [],
        lines: lines.map((l) => ({ id: l.key, page: l.page, name: l.name, quantity: l.quantity.trim() ? Number(l.quantity) : null, amount: amountOf(l.amount)! })),
      });
      await started();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const amountRow = (key: AmountKey, label: string, note = '') => (
    <Row key={key} label={label} note={note}>
      <span className="relative block w-40"><span className="absolute top-2.5 left-3 text-muted" aria-hidden>₹</span>
        <input aria-label={label} aria-invalid={wrong(money[key])} inputMode="decimal" value={money[key]} placeholder="None" onChange={(e) => setMoney({ ...money, [key]: e.target.value })}
          className={`${INPUT} w-full pl-7 text-right tabular-nums ${wrong(money[key]) ? 'border-bad' : 'border-line'}`} /></span>
    </Row>
  );
  const sumRow = (label: string, value: number | null, note: string) => (
    <Row label={label} note={note} strong><span className="block w-40 pr-3 text-right text-lg tabular-nums">{value === null ? 'Not known' : rupees(value)}</span></Row>
  );
  const about1 = (key: keyof typeof about, label: string, type = 'text') => <Field label={label} type={type} value={about[key]} onChange={(e) => setAbout({ ...about, [key]: e.target.value })} />;

  return (
    <form onSubmit={submit}>
      <p className="mt-6 text-muted">Compare these with your files and correct what is wrong. Nothing is checked against the tariff until you say so.</p>
      {problems.length > 0 && (
        <ul className="mt-4 divide-y divide-warn/15 rounded-card bg-warn-soft px-5 text-warn">
          {problems.map((c) => (
            <li key={c.text} className="flex gap-3 py-3"><TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{c.text} <span className="text-sm opacity-80">{c.pages.length > 0 && `See ${c.pages.map((p) => onPage(p, billPages)).join(', ')}.`}</span></span></li>
          ))}
        </ul>
      )}

      <section className={CARD}>
        <h2 className="text-2xl font-medium">Consolidated billing</h2>
        <div className="mt-2 divide-y divide-line">
          {amountRow('bill', 'Total bill amount')}
          {amountRow('nonMedical', 'Total non-medical (non-admissible) amount')}
          {sumRow('Total admissible amount', sums.admissible, 'Bill less non-medical')}
          {amountRow('providerDiscount', 'Provider discount amount')}
          {amountRow('mouDiscount', 'MOU discount amount')}
          {amountRow('copay', 'Co-pay amount')}
          {sumRow('Difference of approval amount', sums.difference, 'What the payer held back beyond the lines above')}
          {amountRow('patientPaid', 'Patient paid amount', 'For your record; not subtracted again')}
          {sumRow('Final claimed amount', sums.final, amounts.approved === null ? 'Bill less the deductions above' : 'As approved')}
        </div>
      </section>

      <section className={CARD}>
        <h2 className="text-2xl font-medium">From the letter</h2>
        <div className="mt-2 divide-y divide-line">
          {amountRow('approved', 'Approved or settled amount', 'Before tax')}
          {amountRow('tds', 'Tax deducted (TDS)')}
          {amountRow('paid', 'Amount paid')}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">{about1('reference', 'Payment reference')}{about1('paidOn', 'Paid on', 'date')}</div>
      </section>

      <section className={CARD}>
        <h2 className="text-2xl font-medium">Claim and tariff</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {about1('patient', 'Patient')}{about1('number', 'Claim number')}{about1('admitted', 'Admitted', 'date')}{about1('discharged', 'Discharged', 'date')}
          <label className="block text-sm text-muted">Agreement
            <select required value={tariff ? tariffId : ''} disabled={!tariffs?.length}
              onChange={(e) => { const t = tariffs!.find((x) => x.id === e.target.value); setTariffId(e.target.value); if (t && !t.rooms.includes(room)) setRoom(roomFor(room, t.rooms)); }} className={`${INPUT} mt-1 block w-full border-line`}>
              <option value="" disabled>{tariffs?.length === 0 ? 'None' : 'Choose'}</option>
              {tariffs?.map((t) => <option key={t.id} value={t.id}>{[t.insurer, t.tpa, t.network, t.hospital].filter(Boolean).join(' · ')} (version {t.version})</option>)}
            </select>
          </label>
          {rooms.length > 0 && (
            <label className="block text-sm text-muted">Room
              <select required value={rooms.includes(room) ? room : ''} onChange={(e) => setRoom(e.target.value)} className={`${INPUT} mt-1 block w-full border-line`}>
                <option value="" disabled>Choose</option>{rooms.map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className={`mt-3 text-sm ${tariffs?.length === 0 ? 'text-warn' : 'text-muted'}`}>
          {!about.admitted ? 'Give the admission date to find the tariff.' : tariffs?.length === 0 ? `No approved tariff covers ${day(about.admitted)}, so this claim cannot be checked.`
            : tariff ? `Valid ${day(tariff.validFrom)} to ${day(tariff.endsOn)}. The tariff on the admission date applies, even if a newer one exists.` : 'Choose the agreement this claim falls under.'}
        </p>
      </section>

      <section className={CARD}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl font-medium">{lines.length} bill {lines.length === 1 ? 'line' : 'lines'}</h2>
          <span className={`tabular-nums ${amounts.bill === total ? 'text-good' : 'text-warn'}`}>{amounts.bill === total ? `Adds up to the bill, ${rupees(total)}` : `${rupees(total)}, but the bill is ${amounts.bill === null ? 'missing' : rupees(amounts.bill)}`}</span>
        </div>
        {!lines.length && <p className="mt-3 text-muted">No lines were found. Add each charge from the bill.</p>}
        {lines.length > 0 && <div aria-hidden className="mt-3 hidden grid-cols-[1fr_5rem_9rem_2.75rem] gap-2 px-3 text-sm text-muted sm:grid"><span>Item</span><span className="text-right">Quantity</span><span className="text-right">Amount (₹)</span></div>}
        <ul className="mt-3 space-y-3 sm:mt-1 sm:space-y-2">
          {lines.map((l, i) => {
            const set = (change: Partial<EditLine>) => setLines(lines.map((x) => (x.key === l.key ? { ...x, ...change } : x)));
            return (
              <li key={l.key} className="grid grid-cols-[4.5rem_1fr_2.75rem] items-center gap-2 sm:grid-cols-[1fr_5rem_9rem_2.75rem]">
                <input aria-label={`Item ${i + 1}`} required value={l.name} onChange={(e) => set({ name: e.target.value })} className={`${INPUT} col-span-3 min-w-0 border-line sm:col-span-1`} />
                <input aria-label={`Quantity of ${l.name}`} type="number" min="0.01" step="any" value={l.quantity} placeholder="Qty" onChange={(e) => set({ quantity: e.target.value })} className={`${INPUT} min-w-0 border-line text-right`} />
                <input aria-label={`Amount of ${l.name}`} inputMode="decimal" required value={l.amount} placeholder="₹" onChange={(e) => set({ amount: e.target.value })} className={`${INPUT} min-w-0 text-right tabular-nums ${wrong(l.amount) ? 'border-bad' : 'border-line'}`} />
                <button type="button" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))} className="grid size-11 place-items-center rounded-full text-muted hover:bg-bad-soft hover:text-bad"><Trash2 size={17} aria-hidden /></button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn btn-quiet mt-3 h-10 px-4" onClick={() => setLines([...lines, { key: crypto.randomUUID(), page: null, name: '', quantity: '', amount: '' }])}><Plus size={18} aria-hidden /> Add a line</button>
      </section>

      <div className="mt-6 space-y-3">
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary" disabled={busy || !tariff || !lines.length}>{busy ? 'Starting…' : 'Check against the tariff'}</button>
          {cancel && <button type="button" className="btn btn-quiet" onClick={cancel}>Cancel</button>}
        </div>
      </div>
    </form>
  );
}

function Row({ label, note, strong, children }: { label: string; note: string; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-center gap-3 py-2.5 ${strong ? 'font-medium' : ''}`}>
      <span className="min-w-0 flex-1">{label}{note && <span className="block text-sm font-normal text-muted">{note}</span>}</span>{children}
    </div>
  );
}
