import { ArrowLeft, ChevronDown, ExternalLink, LoaderCircle, Trash2, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Analysis, ClaimDetail } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ClaimChip } from '../components/claim-ui.tsx';
import { ClaimResultView } from '../components/ClaimResult.tsx';
import { ClaimReviewForm } from '../components/ClaimReview.tsx';
import { Everything } from '../components/Everything.tsx';
import { ErrorNote } from '../components/ui.tsx';
import { label, pages } from '../format.ts';

export function ClaimPage() {
  const id = useParams().id!;
  const navigate = useNavigate();
  const [claim, setClaim] = useState<ClaimDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.claims.get(id).then((c) => { setClaim(c); setError(''); }).catch((err: Error) => setError(err.message)), [id]);

  useEffect(() => { void load(); }, [load]);
  const waiting = claim?.status === 'reading' || claim?.status === 'checking';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [waiting, load]);

  async function remove() {
    if (!confirm('Delete this claim, its files and its result? This cannot be undone.')) return;
    try {
      await api.claims.remove(id);
      navigate('/claims');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const reviewing = claim?.review && (claim.status === 'review' || (claim.status === 'done' && editing));
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <Link to="/claims" className="inline-flex items-center gap-2 text-muted hover:text-ink print:hidden"><ArrowLeft size={18} aria-hidden /> Claims</Link>
      {claim && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 flex-1 basis-60 text-3xl font-medium break-words">{claim.patient || claim.billName}{claim.number && <span className="text-muted"> · {claim.number}</span>}</h1>
            <ClaimChip claim={claim} />
            <button onClick={remove} className="btn h-10 px-4 text-bad hover:bg-bad-soft print:hidden"><Trash2 size={17} aria-hidden /> Delete</button>
          </div>
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 print:hidden">
            <FileLink href={`/api/claims/${id}/file/bill`} name={claim.billName} />
            {claim.letterName && claim.letterName !== claim.billName && <FileLink href={`/api/claims/${id}/file/letter`} name={claim.letterName} />}
          </p>
        </>
      )}
      <div className="mt-4 space-y-3 empty:hidden" aria-live="polite"><ErrorNote>{error}</ErrorNote>{claim?.error && <ErrorNote>{claim.error}</ErrorNote>}</div>
      {claim?.status === 'reading' && !claim.letterName && <AddLetter id={id} done={load} />}
      {waiting && claim && (claim.status === 'checking' || claim.letterName) && (
        <div className="mt-6 flex flex-col items-center rounded-card bg-surface px-6 py-16 text-center" aria-live="polite">
          <LoaderCircle size={36} aria-hidden className="animate-spin text-brand" />
          <p className="mt-5 text-xl font-medium">{claim.status === 'reading' ? 'Reading the bill and the letter' : 'Checking against the tariff'}</p>
          <p className="mt-1 text-muted">{claim.status === 'reading' ? 'This can take a few minutes. You can leave this page.' : 'This usually takes less than a minute.'}</p>
        </div>
      )}
      {claim && [claim.bill, claim.letter].some((a) => a?.sample) && <p className="mt-6 rounded-2xl bg-warn-soft px-4 py-3 text-warn">These are made-up sample results, not read from your files.</p>}
      {claim && reviewing && <ClaimReviewForm claim={claim} cancel={editing ? () => setEditing(false) : null} started={async () => { setEditing(false); await load(); }} />}
      {claim?.result && !editing && <ClaimResultView claim={claim} reload={load} edit={() => setEditing(true)} />}
      {claim && !waiting && <Rest claim={claim} />}
    </main>
  );
}

function FileLink({ href, name }: { href: string; name: string }) {
  return <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 text-brand-strong underline"><ExternalLink size={16} aria-hidden className="shrink-0" /><span className="truncate">{name}</span></a>;
}

/** Only seen if the second upload was cut off. */
function AddLetter({ id, done }: { id: string; done: () => Promise<void> }) {
  const [error, setError] = useState('');
  async function add(file: File | undefined) {
    if (!file) return;
    try {
      await api.claims.addLetter(id, file);
      await done();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <label className="mt-6 block rounded-card bg-warn-soft p-6 text-warn">
      <span className="font-medium">The settlement letter is missing. Add it to continue.</span>
      <input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => void add(e.target.files?.[0])} className="mt-3 block" />
      <ErrorNote>{error}</ErrorNote>
    </label>
  );
}

/** Whatever else the files say, so nothing that was read is out of sight. */
function Rest({ claim }: { claim: ClaimDetail }) {
  const parts = [['Hospital bill', claim.bill], ['Settlement letter', claim.letter]] as [string, Analysis | null][];
  if (!parts.some(([, a]) => a?.segments.length)) return null;
  return (
    <details className="group mt-6 rounded-card bg-surface p-6 print:hidden">
      <summary className="flex list-none items-center gap-3 text-2xl font-medium">Everything else that was read <ChevronDown size={22} aria-hidden className="ml-auto transition-transform group-open:rotate-180" /></summary>
      {parts.map(([title, analysis]) => analysis?.segments.map((s) => (
        <section key={`${title}${s.pages[0]}`} className="mt-6">
          <h3 className="text-xl font-medium">{claim.letter ? `${title}: ` : ''}{s.name ?? s.title ?? label(s.type)} <span className="text-base font-normal text-muted">{pages(s.pages)}</span></h3>
          {s.needsReview && s.reviewReasons.length > 0 && <p className="mt-2 flex gap-2 text-sm text-warn"><TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />{s.reviewReasons.join('; ')}</p>}
          {s.content && <Everything content={s.content} showPages={s.pages[0] !== s.pages[1]} />}
        </section>
      )))}
    </details>
  );
}
