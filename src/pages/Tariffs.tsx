import { ChevronRight, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { TariffSummary } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import { Field, TariffChip } from '../components/tariff-ui.tsx';
import { ErrorNote } from '../components/ui.tsx';
import { day } from '../format.ts';
import { useSession } from '../session.tsx';

export function Tariffs() {
  const { user } = useSession();
  const [tariffs, setTariffs] = useState<TariffSummary[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.tariffs.list().then((t) => { setTariffs(t); setError(''); }).catch((err: Error) => setError(err.message)), []);
  const reading = tariffs?.some((t) => t.status === 'reading');
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [reading, load]);

  return (
    <main className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="text-4xl font-medium">Tariffs</h1>
      <p className="mt-2 text-muted">The rates agreed with each insurer. An approved tariff cannot be changed; a correction is a new version.</p>
      {user!.tariffs!.includes('upload') && <Uploader />}
      <div className="mt-8 space-y-3">
        <ErrorNote>{error}</ErrorNote>
        {tariffs?.length === 0 && <p className="py-6 text-center text-muted">No tariffs yet.</p>}
        {tariffs?.map((t) => (
          <Link key={t.id} to={`/tariffs/${t.id}`} className="flex items-center gap-4 rounded-3xl bg-surface p-4 transition-colors hover:bg-brand-soft">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-canvas text-brand" aria-hidden><FileSpreadsheet size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{t.insurer || t.fileName}{t.hospital && ` · ${t.hospital}`}</span>
              <span className="block truncate text-sm text-muted">
                {[t.version && `Version ${t.version}`, t.validFrom && `${day(t.validFrom)} to ${day(t.endsOn)}`, t.tpa, t.network].filter(Boolean).join(' · ') || t.error || t.fileName}
              </span>
            </span>
            <TariffChip status={t.status} />
            <ChevronRight size={20} aria-hidden className="hidden text-muted sm:block" />
          </Link>
        ))}
      </div>
      {tariffs?.some((t) => t.status === 'approved') && <Lookup tariffs={tariffs.filter((t) => t.status === 'approved')} />}
    </main>
  );
}

function Uploader() {
  const { config } = useSession();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; id?: string } | null>(null);

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    if (file.size > config.maxFileMb * 1024 * 1024) return setError({ message: `Files can be up to ${config.maxFileMb} MB.` });
    setError(null);
    setBusy(true);
    try {
      navigate(`/tariffs/${(await api.tariffs.upload(file)).id}`);
    } catch (err) {
      setError({ message: (err as Error).message, id: err instanceof ApiError ? err.body.id : undefined });
      setBusy(false);
    }
  }

  return (
    <section className="mt-7 space-y-4">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files[0]); }}
        className="flex flex-wrap items-center gap-4 rounded-card border-2 border-dashed border-line p-6"
      >
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand-strong" aria-hidden><UploadCloud size={24} /></span>
        <span className="min-w-0 flex-1 basis-48">
          <span className="block font-medium">Add a tariff or a new version</span>
          <span className="text-sm text-muted">Excel is the most exact. PDF, PNG and JPEG work too. The original is kept.</span>
        </span>
        <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Choose a file'}</button>
        <input ref={input} type="file" hidden accept=".xlsx,application/pdf,image/png,image/jpeg" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {error && <ErrorNote>{error.message} {error.id && <Link className="underline" to={`/tariffs/${error.id}`}>Open it</Link>}</ErrorNote>}
    </section>
  );
}

/** Which version applied on the day of treatment. */
function Lookup({ tariffs }: { tariffs: TariffSummary[] }) {
  const parties = [...new Map(tariffs.map((t) => [[t.insurer, t.tpa, t.network, t.hospital].join('|').toLowerCase(), t])).values()];
  const [answer, setAnswer] = useState<{ date: string; tariff: TariffSummary | null } | null>(null);
  const [error, setError] = useState('');

  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const { insurer, tpa, network, hospital } = parties[Number(form.get('party'))]!;
    const date = String(form.get('date'));
    setError('');
    try {
      setAnswer({ date, tariff: await api.tariffs.applicable({ insurer, tpa, network, hospital, date }) });
    } catch (err) {
      setAnswer(null);
      setError((err as Error).message);
    }
  }

  return (
    <section className="mt-10 rounded-card bg-surface p-6">
      <h2 className="text-2xl font-medium">Which rates applied?</h2>
      <form onSubmit={find} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-64 text-sm text-muted">Agreement
          <select name="party" className="mt-1 block h-11 w-full rounded-2xl border border-line bg-canvas px-3 text-base text-ink">
            {parties.map((t, i) => <option key={t.id} value={i}>{[t.insurer, t.tpa, t.network, t.hospital].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>
        <Field label="Treatment date" name="date" type="date" required />
        <button className="btn btn-primary">Find</button>
      </form>
      <div className="mt-4 empty:hidden" aria-live="polite">
        <ErrorNote>{error}</ErrorNote>
        {answer && (answer.tariff
          ? <p>On {day(answer.date)}, <Link className="font-medium text-brand-strong underline" to={`/tariffs/${answer.tariff.id}`}>version {answer.tariff.version}</Link> applied ({day(answer.tariff.validFrom)} to {day(answer.tariff.endsOn)}).</p>
          : <p className="rounded-2xl bg-warn-soft px-4 py-3 text-warn">No approved tariff covers {day(answer.date)}. A claim from that day cannot be validated.</p>)}
      </div>
    </section>
  );
}
