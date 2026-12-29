import { ArrowLeft, Download, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import type { Rate, TariffDetail } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Field, TariffChip } from '../components/tariff-ui.tsx';
import { Chip, ErrorNote } from '../components/ui.tsx';
import { day, rupees } from '../format.ts';

const CARD = 'mt-6 rounded-card bg-surface p-6';
const values = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));

export function TariffPage() {
  const id = useParams().id!;
  const [tariff, setTariff] = useState<TariffDetail | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.tariffs.get(id).then(setTariff).catch((err: Error) => setError(err.message)), [id]);

  useEffect(() => { void load(); }, [load]);
  const reading = tariff?.status === 'reading';
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [reading, load]);

  /** Runs a change, then shows what the server now has. True if it worked. */
  const act: Act = async (change) => {
    setError('');
    try {
      await change();
      await load();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <Link to="/tariffs" className="inline-flex items-center gap-2 text-muted hover:text-ink"><ArrowLeft size={18} aria-hidden /> Tariffs</Link>
      {tariff && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 text-3xl font-medium">{tariff.insurer || tariff.fileName}{tariff.version && <span className="text-muted"> · Version {tariff.version}</span>}</h1>
            <TariffChip status={tariff.status} />
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted">
            <a href={`/api/tariffs/${id}/file`} className="inline-flex items-center gap-1.5 text-brand-strong underline"><Download size={16} aria-hidden /> {tariff.fileName}</a>
            <span>Uploaded by {tariff.uploadedBy}</span>
            {tariff.approvedBy && <span>Approved by {tariff.approvedBy}</span>}
          </p>
        </>
      )}
      <div className="sticky top-20 z-10 mt-4 empty:hidden"><ErrorNote>{error}</ErrorNote></div>
      {tariff?.status === 'reading' && <p className={CARD}>Reading the file. A PDF can take a few minutes; you can leave this page.</p>}
      {tariff?.status === 'failed' && <p className={CARD}>{tariff.error}</p>}
      {tariff && !['reading', 'failed'].includes(tariff.status) && (
        <>
          {tariff.canEdit && <Warnings tariff={tariff} />}
          <Details key={`${tariff.revision}`} tariff={tariff} act={act} />
          <Rates tariff={tariff} act={act} />
          <Rules tariff={tariff} act={act} />
          {tariff.canEdit && <Decision tariff={tariff} act={act} />}
        </>
      )}
      {tariff && <HistoryList tariff={tariff} />}
    </main>
  );
}

type Act = (change: () => Promise<unknown>) => Promise<boolean>;
interface Part { tariff: TariffDetail; act: Act }

function Warnings({ tariff }: { tariff: TariffDetail }) {
  if (!tariff.warnings.length) return null;
  return (
    <section className="mt-6 rounded-card bg-warn-soft p-6 text-warn">
      <h2 className="flex items-center gap-2 text-lg font-medium"><TriangleAlert size={20} aria-hidden /> Check these against the original</h2>
      <ul className="mt-2 list-disc space-y-1 pl-6">{tariff.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
    </section>
  );
}

function Details({ tariff: t, act }: Part) {
  const [editing, setEditing] = useState(t.canEdit && !(t.insurer && t.hospital && t.validFrom && t.validTo));
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const details = values(e.currentTarget);
    if (await act(() => api.tariffs.saveDetails(t.id, details))) setEditing(false);
  }
  const early = t.validTo !== t.endsOn;
  return (
    <section className={CARD}>
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-medium">Agreement</h2>
        {t.canEdit && !editing && <button className="btn btn-quiet h-10 px-4" onClick={() => setEditing(true)}>Edit</button>}
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Insurer" name="insurer" defaultValue={t.insurer} required />
          <Field label="Hospital" name="hospital" defaultValue={t.hospital} required />
          <Field label="TPA, if any" name="tpa" defaultValue={t.tpa} />
          <Field label="Network or plan, if any" name="network" defaultValue={t.network} />
          <Field label="Valid from" name="validFrom" type="date" defaultValue={t.validFrom ?? ''} required />
          <Field label="Valid to" name="validTo" type="date" defaultValue={t.validTo ?? ''} required />
          <Field label="Reference" name="reference" defaultValue={t.reference} />
          <div className="flex items-end gap-2"><button className="btn btn-primary">Save</button><button type="button" className="btn btn-quiet" onClick={() => setEditing(false)}>Cancel</button></div>
        </form>
      ) : (
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          {[['Insurer', t.insurer], ['TPA', t.tpa], ['Network', t.network], ['Hospital', t.hospital],
            ['Valid', `${day(t.validFrom)} to ${day(t.endsOn)}${early ? ` (agreed until ${day(t.validTo)})` : ''}`], ['Reference', t.reference]].map(([k, v]) => (
            <div key={k}><dt className="text-sm text-muted">{k}</dt><dd>{v || 'Not given'}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Rates({ tariff, act }: Part) {
  const open = tariff.rates.filter((r) => r.problem).length;
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // a rate's id, or 'new'
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = tariff.rates.filter((r) => (!onlyOpen || !open || r.problem) && words.every((w) => `${r.code} ${r.name} ${r.room} ${r.section}`.toLowerCase().includes(w)));
  const sections = [...new Set(shown.map((r) => r.section))];

  const coded = tariff.rates.some((r) => r.code);

  const form = (rate: Rate | null) => (
    <RateForm key={rate?.id ?? 'new'} rate={rate} close={() => setEditing(null)}
      save={(fields) => act(() => api.tariffs.saveRate(tariff.id, rate?.id ?? null, fields))}
      remove={rate && (() => act(() => api.tariffs.removeRate(tariff.id, rate.id)))} />
  );

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-2xl font-medium">{tariff.rates.length} rates</h2>
        {open > 0 && <button onClick={() => setOnlyOpen(!onlyOpen)} aria-pressed={onlyOpen}><Chip tone="warn" icon={TriangleAlert}>{onlyOpen ? 'Show all' : `${open} to check`}</Chip></button>}
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search rates" aria-label="Search rates" className="h-10 w-full rounded-full border border-line bg-canvas px-4 sm:w-56" />
        {tariff.canEdit && <button className="btn btn-quiet h-10 px-4" onClick={() => setEditing('new')}><Plus size={18} aria-hidden /> Add</button>}
      </div>
      {editing === 'new' && form(null)}
      {!shown.length && <p className="mt-4 text-muted">No rates match.</p>}
      {sections.map((section) => (
        <div key={section} className="mt-6">
          <h3 className="font-medium text-muted">{section}</h3>
          <ul className="mt-1 divide-y divide-line">
            {shown.filter((r) => r.section === section).map((r) => (
              <li key={r.id} className="py-2.5">
                {editing === r.id ? form(r) : (
                  <div className="flex items-start gap-3">
                    {coded && <span className="hidden w-20 shrink-0 text-sm leading-6 text-muted sm:block">{r.code}</span>}
                    <span className="min-w-0 flex-1">
                      {r.name}{r.room && <span className="text-muted"> · {r.room}</span>}
                      {(r.stay || r.includes) && <span className="block text-sm text-muted">{[r.stay, r.includes].filter(Boolean).join(' · ')}</span>}
                      {r.problem && <span className="block text-sm text-warn">{r.problem} ({r.source})</span>}
                    </span>
                    <span className="shrink-0 text-right font-medium tabular-nums">{r.amount === null ? r.amountText || 'No amount' : rupees(r.amount)}{r.unit && <span className="font-normal text-muted"> {r.unit}</span>}</span>
                    {tariff.canEdit && <button className="shrink-0 p-1 text-muted hover:text-ink" aria-label={`Edit ${r.name} ${r.room}`} onClick={() => setEditing(r.id)}><Pencil size={16} aria-hidden /></button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function RateForm({ rate: r, save, remove, close }: {
  rate: Rate | null; save: (fields: Record<string, string>) => Promise<boolean>; remove: (() => Promise<boolean>) | null; close: () => void;
}) {
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (await save(values(e.currentTarget))) close();
  }
  const amount = r && r.amount !== null ? String(r.amount / 100) : r?.amountText ?? '';
  return (
    <form onSubmit={submit} className="my-2 grid gap-3 rounded-3xl bg-canvas p-4 sm:grid-cols-6">
      <Field label="Name" name="name" defaultValue={r?.name} required className="sm:col-span-3" />
      <Field label="Code" name="code" defaultValue={r?.code} />
      <Field label="Room" name="room" defaultValue={r?.room} />
      <Field label="Rate (₹)" name="amount" defaultValue={amount} required />
      <Field label="Section" name="section" defaultValue={r?.section} className="sm:col-span-2" />
      <Field label="Stay" name="stay" defaultValue={r?.stay} />
      <Field label="Per" name="unit" defaultValue={r?.unit} placeholder="per day" />
      <Field label="Included" name="includes" defaultValue={r?.includes} className="sm:col-span-2" />
      <div className="flex flex-wrap gap-2 sm:col-span-6">
        <button className="btn btn-primary h-10 px-4">{r?.problem ? 'This is right' : 'Save'}</button>
        <button type="button" className="btn btn-quiet h-10 px-4" onClick={close}>Cancel</button>
        {remove && <button type="button" className="btn h-10 px-4 text-bad" onClick={async () => { if (await remove()) close(); }}><Trash2 size={16} aria-hidden /> Remove</button>}
      </div>
    </form>
  );
}

function Rules({ tariff, act }: Part) {
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { text } = values(form);
    if (await act(() => api.tariffs.addRule(tariff.id, text!))) form.reset();
  }
  return (
    <section className={CARD}>
      <h2 className="text-2xl font-medium">{tariff.rules.length} rules</h2>
      <ul className="mt-3 divide-y divide-line">
        {tariff.rules.map((r) => (
          <li key={r.id} className="flex items-start gap-3 py-2.5">
            <span className="min-w-0 flex-1">{r.text}</span>
            {r.kind !== 'Other' && <Chip tone="brand">{r.kind}{r.value && `: ${r.value}`}</Chip>}
            {tariff.canEdit && <button className="p-1 text-muted hover:text-bad" aria-label={`Remove the rule: ${r.text}`} onClick={() => act(() => api.tariffs.removeRule(tariff.id, r.id))}><Trash2 size={16} aria-hidden /></button>}
          </li>
        ))}
      </ul>
      {tariff.canEdit && (
        <form onSubmit={add} className="mt-3 flex items-end gap-3">
          <Field label="Add a rule, as the agreement words it" name="text" required className="flex-1" />
          <button className="btn btn-quiet">Add</button>
        </form>
      )}
    </section>
  );
}

function Decision({ tariff: t, act }: Part) {
  const [checked, setChecked] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  return (
    <section className={CARD}>
      <h2 className="text-2xl font-medium">Approve</h2>
      {t.whyNot && <p className="mt-2 text-muted">{t.whyNot}</p>}
      {t.effect && <p className="mt-2">{t.effect}</p>}
      {t.canApprove && (
        <label className="mt-4 flex cursor-pointer gap-3">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1 size-4.5 shrink-0 accent-brand" />
          I compared these rates and rules with the original file. After approval they cannot be changed.
        </label>
      )}
      {rejecting ? (
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); const { reason } = values(e.currentTarget); void act(() => api.tariffs.reject(t.id, reason!)); }}>
          <Field label="Why is it rejected?" name="reason" required className="flex-1" />
          <button className="btn btn-primary">Reject</button>
          <button type="button" className="btn btn-quiet" onClick={() => setRejecting(false)}>Cancel</button>
        </form>
      ) : (
        <div className="mt-4 flex gap-3">
          {t.canApprove && <button className="btn btn-primary" disabled={!checked} onClick={() => act(() => api.tariffs.approve(t.id, t.revision))}>Approve this version</button>}
          <button className="btn btn-quiet" onClick={() => setRejecting(true)}>Reject</button>
        </div>
      )}
    </section>
  );
}

function HistoryList({ tariff }: { tariff: TariffDetail }) {
  return (
    <section className={CARD}>
      <h2 className="text-2xl font-medium">History</h2>
      <ol className="mt-3 space-y-2">
        {tariff.history.map((h, i) => (
          <li key={i} className="text-sm">
            <span className="text-muted">{new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · {h.actor} · </span>
            <span className="font-medium">{h.action}</span>{h.detail && ` · ${h.detail}`}
          </li>
        ))}
      </ol>
    </section>
  );
}
