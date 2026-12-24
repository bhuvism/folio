import { ChevronRight, FileText, UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { DocumentSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ErrorNote, StatusChip } from '../components/ui.tsx';
import { date, fileSize } from '../format.ts';
import { useSession } from '../session.tsx';

export function Documents() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () => api.list().then((d) => { setDocuments(d); setError(''); }).catch((err: Error) => setError(err.message)),
    [],
  );
  const pending = documents?.some((d) => d.status === 'queued' || d.status === 'processing');
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [pending, load]);

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-4xl font-medium">My documents</h1>
      <Uploader />
      <div className="mt-8 space-y-3">
        <ErrorNote>{error}</ErrorNote>
        {documents?.length === 0 && <p className="py-6 text-center text-muted">Nothing here yet. Your uploads will appear in this list.</p>}
        {documents?.map((d) => (
          <Link key={d.id} to={`/documents/${d.id}`} className="flex items-center gap-4 rounded-3xl bg-surface p-4 transition-colors hover:bg-brand-soft">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-canvas text-brand" aria-hidden><FileText size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{d.name}</span>
              <span className="text-sm text-muted">{fileSize(d.size)} · Deleted on {date(d.expiresAt)}</span>
            </span>
            <StatusChip status={d.status} />
            <ChevronRight size={20} aria-hidden className="hidden text-muted sm:block" />
          </Link>
        ))}
      </div>
    </main>
  );
}

function Uploader() {
  const { config } = useSession();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [consent, setConsent] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    if (!consent) return setError('Please tick the box below first.');
    if (file.size > config.maxFileMb * 1024 * 1024) return setError(`Files can be up to ${config.maxFileMb} MB.`);
    setError('');
    setBusy(true);
    try {
      const { id } = await api.upload(file);
      navigate(`/documents/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="mt-7 space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); }}
        className={`flex flex-col items-center rounded-card border-2 border-dashed px-6 py-12 text-center transition-colors ${over ? 'border-brand bg-brand-soft' : 'border-line'}`}
      >
        <span className="grid size-14 place-items-center rounded-3xl bg-brand-soft text-brand-strong" aria-hidden><UploadCloud size={28} /></span>
        <p className="mt-4 text-xl font-medium">Drop your file here</p>
        <p className="mt-1 text-muted">PDF, PNG or JPEG, up to {config.maxFileMb} MB. {config.dailyUploads} uploads a day.</p>
        <button className="btn btn-primary mt-6" disabled={!consent || busy} onClick={() => input.current?.click()}>
          {busy ? 'Uploading…' : 'Choose a file'}
        </button>
        <input
          ref={input} type="file" hidden accept="application/pdf,image/png,image/jpeg"
          onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}
        />
      </div>
      <label className="flex cursor-pointer gap-3 text-muted">
        <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setError(''); }} className="mt-1 size-4.5 shrink-0 accent-brand" />
        <span>
          I may share this document, and I agree to it being read automatically. It is deleted after {config.retentionDays} days.
        </span>
      </label>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
