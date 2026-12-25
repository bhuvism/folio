import { ArrowDown, ArrowLeft, ArrowUp, Check, LoaderCircle, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Comparison, Content, DocumentDetail, Segment } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Chip, ErrorNote, StatusChip, type Tone } from '../components/ui.tsx';
import { Insights } from '../components/Insights.tsx';
import { hasSummary, LabSummary } from '../components/LabSummary.tsx';
import { fieldText, label, pages } from '../format.ts';

const CHECK_BELOW = 0.75;

export function DocumentPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const load = () =>
      api.get(id)
        .then((d) => {
          if (left) return;
          setDoc(d);
          if (d.status === 'queued' || d.status === 'processing') timer = setTimeout(load, 2000);
        })
        .catch((err: Error) => { if (!left) setError(err.message); });
    void load();
    return () => { left = true; clearTimeout(timer); };
  }, [id]);

  async function remove() {
    if (!confirm('Delete this document and its results? This cannot be undone.')) return;
    try {
      await api.remove(id);
      navigate('/documents');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <Link to="/documents" className="btn btn-quiet -ml-4 h-10 px-4"><ArrowLeft size={18} aria-hidden /> My documents</Link>
      <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>
      {doc && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <h1 className="min-w-0 flex-1 basis-60 text-3xl font-medium break-words">{doc.name}</h1>
            <StatusChip status={doc.status} />
            <button onClick={remove} className="btn h-10 px-4 text-bad hover:bg-bad-soft"><Trash2 size={17} aria-hidden /> Delete</button>
          </div>
          <div aria-live="polite">
            {(doc.status === 'queued' || doc.status === 'processing') && (
              <div className="mt-8 flex flex-col items-center rounded-card bg-surface px-6 py-16 text-center">
                <LoaderCircle size={36} aria-hidden className="animate-spin text-brand" />
                <p className="mt-5 text-xl font-medium">Reading your document</p>
                <p className="mt-1 text-muted">This can take a few minutes. You can leave this page; the results will be in your list.</p>
              </div>
            )}
            {doc.status === 'failed' && <div className="mt-8"><ErrorNote>{doc.error}</ErrorNote></div>}
          </div>
          {doc.result && (
            <>
              {doc.result.sample && (
                <p className="mt-6 flex gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-warn">
                  <TriangleAlert size={20} aria-hidden className="mt-0.5 shrink-0" />
                  These are made-up sample results, not read from your file.
                </p>
              )}
              <p className="mt-6 text-muted">
                {doc.result.segments.length} {doc.result.segments.length === 1 ? 'document' : 'documents'} found in {doc.result.pageCount} {doc.result.pageCount === 1 ? 'page' : 'pages'}
              </p>
              <div className="mt-3 space-y-4">{doc.result.segments.map((s) => <SegmentCard key={s.pages[0]} segment={s} documentId={doc.id} />)}</div>
            </>
          )}
        </>
      )}
    </main>
  );
}

function SegmentCard({ segment, documentId }: { segment: Segment; documentId: string }) {
  const name = segment.name ?? (segment.type === 'other' && segment.title ? segment.title : label(segment.type));
  const fields = Object.entries(segment.fields ?? {});
  return (
    <section className="rounded-card bg-surface p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="min-w-0 text-2xl font-medium break-words">{name}</h2>
        <span className="text-muted">{pages(segment.pages)}</span>
        {segment.needsReview && <span className="ml-auto"><Chip tone="warn" icon={TriangleAlert}>Please check</Chip></span>}
      </div>
      {segment.needsReview && segment.reviewReasons.length > 0 && (
        <ul className="mt-4 list-disc space-y-1 rounded-2xl bg-warn-soft py-3 pr-4 pl-9 text-sm text-warn">
          {segment.reviewReasons.map((reason) => <li key={reason}>{reason.charAt(0).toUpperCase() + reason.slice(1)}</li>)}
        </ul>
      )}
      {segment.type === 'lab_report' && hasSummary(segment.comparisons) && <LabSummary comparisons={segment.comparisons!} />}
      <Insights segment={segment} name={name} documentId={documentId} />
      {fields.length > 0 && (
        <dl className="mt-5 grid gap-2 sm:grid-cols-2">
          {fields.map(([name, { value, confidence }]) => {
            const text = fieldText(value);
            const doubtful = text !== '' && confidence !== null && confidence < CHECK_BELOW;
            return (
              <div key={name} className={`rounded-2xl p-4 ${doubtful ? 'bg-warn-soft' : 'bg-canvas'}`}>
                <dt className={`text-sm ${doubtful ? 'text-warn' : 'text-muted'}`}>{label(name)}{doubtful && ' · check this value'}</dt>
                <dd className="mt-0.5 font-medium break-words">{text || <span className="font-normal text-muted">Not found</span>}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {segment.content && <Everything content={segment.content} comparisons={segment.comparisons ?? []} showPages={segment.pages[0] !== segment.pages[1]} />}
    </section>
  );
}

const OUTCOME: Record<Comparison['outcome'], { tone: Tone; icon?: LucideIcon; text: string } | null> = {
  within: { tone: 'good', icon: Check, text: 'Within' },
  below: { tone: 'bad', icon: ArrowDown, text: 'Below' },
  above: { tone: 'bad', icon: ArrowUp, text: 'Above' },
  differs: { tone: 'bad', icon: TriangleAlert, text: 'Differs' },
  check: { tone: 'warn', icon: TriangleAlert, text: 'Check' },
  no_reference: null,
};

function Compared({ result }: { result?: Comparison }) {
  const outcome = result && OUTCOME[result.outcome];
  if (!outcome) return <span className="text-muted">{result ? 'No range' : ''}</span>;
  const { low, high } = result;
  const used = low !== undefined && high !== undefined ? `${low} to ${high}` : low !== undefined ? `from ${low}` : high !== undefined ? `up to ${high}` : '';
  return (
    <>
      <Chip tone={outcome.tone} icon={outcome.icon}>{outcome.text}</Chip>
      {used && <span className="mt-1 block text-xs whitespace-nowrap text-muted">{used}</span>}
      {result.assumesNotPregnant && <span className="block text-xs whitespace-nowrap text-muted">if not pregnant</span>}
    </>
  );
}

/** All that was read, as printed. Wide tables scroll inside their own box. */
function Everything({ content, comparisons, showPages }: { content: Content; comparisons: Comparison[]; showPages: boolean }) {
  const { details, tables, notes } = content;
  if (details.length + tables.length + notes.length === 0) return null;
  const from = (page: number) => showPages && <span className="ml-2 text-sm font-normal text-muted">Page {page}</span>;
  return (
    <div className="mt-6 space-y-6 border-t border-line pt-6">
      {details.length > 0 && (
        <div>
          <h3 className="font-medium">Details as printed</h3>
          <dl className="mt-2 divide-y divide-line">
            {details.map((d, i) => (
              <div key={i} className="grid gap-x-6 py-2 sm:grid-cols-[2fr_3fr]">
                <dt className="text-muted">{d.label || 'No label'}{from(d.page)}</dt>
                <dd className="break-words whitespace-pre-line">{d.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {comparisons.length > 0 && (
        <p className="text-sm text-muted">
          “Compared” checks each result against the range printed on this report. It is not medical advice.
        </p>
      )}
      {tables.map((t, i) => {
        const compared = comparisons.filter((c) => c.table === i);
        return (
        <div key={i}>
          <h3 className="font-medium">{t.title || 'Table'}{from(t.page)}</h3>
          <div className="mt-2 overflow-x-auto rounded-2xl bg-canvas" tabIndex={0} role="group" aria-label={t.title || 'Table'}>
            <table className="w-full text-left text-sm">
              <thead className="text-muted">
                <tr>{t.columns.map((c, j) => <th key={j} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">{c}</th>)}
                  {compared.length > 0 && <th scope="col" className="sticky right-0 border-l border-line bg-canvas px-4 py-2.5 font-medium">Compared</th>}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, r) => (
                  <tr key={r} className="border-t border-line">{row.map((cell, j) => <td key={j} className="px-4 py-2.5 align-top whitespace-pre-line">{cell}</td>)}
                    {compared.length > 0 && <td className="sticky right-0 border-l border-line bg-canvas px-4 py-2 align-top"><Compared result={compared.find((c) => c.row === r)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        );
      })}
      {notes.length > 0 && (
        <div>
          <h3 className="font-medium">Other text</h3>
          <div className="mt-2 space-y-2">{notes.map((n, i) => <p key={i} className="break-words whitespace-pre-line">{n.text}{from(n.page)}</p>)}</div>
        </div>
      )}
    </div>
  );
}
