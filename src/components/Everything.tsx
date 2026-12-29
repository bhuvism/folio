import { ArrowDown, ArrowUp, Check, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Comparison, Content } from '../../shared/types.ts';
import { Chip, type Tone } from './ui.tsx';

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
export function Everything({ content, comparisons = [], showPages }: { content: Content; comparisons?: Comparison[]; showPages: boolean }) {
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
