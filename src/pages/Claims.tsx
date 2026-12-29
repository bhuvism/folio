import { ChevronRight, FileCheck2, FileText, ReceiptText } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ClaimListItem } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ClaimChip } from '../components/claim-ui.tsx';
import { ErrorNote } from '../components/ui.tsx';
import { date } from '../format.ts';
import { useSession } from '../session.tsx';

export function Claims() {
  const [claims, setClaims] = useState<ClaimListItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.claims.list().then((c) => { setClaims(c); setError(''); }).catch((err: Error) => setError(err.message)), []);
  const pending = claims?.some((c) => c.status === 'reading' || c.status === 'checking');
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [pending, load]);

  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="text-4xl font-medium">Claims</h1>
      <p className="mt-2 text-muted">Check a hospital bill and its settlement letter against the agreed tariff.</p>
      <NewClaim />
      <div className="mt-8 space-y-3">
        <ErrorNote>{error}</ErrorNote>
        {claims?.length === 0 && <p className="py-6 text-center text-muted">No claims yet.</p>}
        {claims?.map((c) => (
          <Link key={c.id} to={`/claims/${c.id}`} className="flex items-center gap-4 rounded-3xl bg-surface p-4 transition-colors hover:bg-brand-soft">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-canvas text-brand" aria-hidden><ReceiptText size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.patient || c.billName}{c.number && ` · ${c.number}`}</span>
              <span className="block truncate text-sm text-muted">Added {date(c.createdAt)} · Deleted on {date(c.expiresAt)}</span>
            </span>
            <ClaimChip claim={c} />
            <ChevronRight size={20} aria-hidden className="hidden text-muted sm:block" />
          </Link>
        ))}
      </div>
    </main>
  );
}

function NewClaim() {
  const { config } = useSession();
  const navigate = useNavigate();
  const [bill, setBill] = useState<File | null>(null);
  const [letter, setLetter] = useState<File | null>(null);
  const [both, setBoth] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = bill && (both || letter) && consent;

  async function start() {
    if (!bill || !ready || busy) return;
    if ([bill, both ? null : letter].some((f) => f && f.size > config.maxFileMb * 1024 * 1024)) return setError(`Files can be up to ${config.maxFileMb} MB each.`);
    setError('');
    setBusy(true);
    let id = '';
    try {
      id = (await api.claims.add(bill, both)).id;
      if (!both) await api.claims.addLetter(id, letter!);
      navigate(`/claims/${id}`);
    } catch (err) {
      // Half a claim is of no use, so a second try starts afresh.
      if (id) await api.claims.remove(id).catch(() => undefined);
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="mt-7 rounded-card bg-surface p-5 sm:p-6">
      <h2 className="text-2xl font-medium">New claim</h2>
      <div className={`mt-4 grid gap-3 ${both ? '' : 'sm:grid-cols-2'}`}>
        <Slot title={both ? 'Hospital bill and letter' : 'Hospital bill'} hint="With the list of charges" file={bill} choose={setBill} icon={<ReceiptText size={22} />} />
        {!both && <Slot title="Settlement letter" hint="Or the insurer’s approval letter" file={letter} choose={setLetter} icon={<FileCheck2 size={22} />} />}
      </div>
      <div className="mt-4 space-y-2 text-muted">
        <label className="flex cursor-pointer gap-3"><input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} className="mt-1 size-4.5 shrink-0 accent-brand" /> Both are in one file</label>
        <label className="flex cursor-pointer gap-3"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4.5 shrink-0 accent-brand" />
          <span>I may share these documents, and I agree to them being read automatically. They are deleted after {config.retentionDays} days.</span></label>
      </div>
      <button className="btn btn-primary mt-5" disabled={!ready || busy} onClick={start}>{busy ? 'Uploading…' : 'Read the claim'}</button>
      <div className="mt-4 empty:hidden"><ErrorNote>{error}</ErrorNote></div>
    </section>
  );
}

function Slot({ title, hint, file, choose, icon }: { title: string; hint: string; file: File | null; choose: (f: File) => void; icon: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <button
        type="button" onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}
        className={`flex w-full items-center gap-4 rounded-3xl border-2 p-4 text-left transition-colors hover:border-brand ${file ? 'border-brand bg-canvas' : 'border-dashed border-line bg-canvas'}`}
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-strong" aria-hidden>{file ? <FileText size={22} /> : icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="block truncate text-sm text-muted">{file ? file.name : hint}</span>
        </span>
        <span className="shrink-0 text-sm font-medium text-brand">{file ? 'Change' : 'Choose'}</span>
      </button>
      <input ref={input} type="file" hidden accept="application/pdf,image/png,image/jpeg" onChange={(e) => { const f = e.target.files?.[0]; if (f) choose(f); e.target.value = ''; }} />
    </div>
  );
}
