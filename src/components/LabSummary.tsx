import { ChevronDown, CircleAlert, CircleCheck, CircleDot, ExternalLink, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import type { BodyArea, Comparison, Level } from '../../shared/types.ts';
import { healthLinks } from '../health-links.ts';
import { BodyMap, LEVEL_COLOR, PLACES, type AreaLevels } from './BodyMap.tsx';

const GROUPS: { level: Level; title: string; icon: LucideIcon; text: string; soft: string }[] = [
  { level: 'attention', title: 'Needs attention', icon: CircleAlert, text: 'text-bad', soft: 'bg-bad-soft' },
  { level: 'borderline', title: 'Borderline', icon: CircleDot, text: 'text-warn', soft: 'bg-warn-soft' },
  { level: 'normal', title: 'Within range', icon: CircleCheck, text: 'text-good', soft: 'bg-good-soft' },
];
const RANK: Record<Level, number> = { attention: 2, borderline: 1, normal: 0 };

type Graded = Comparison & { level: Level };

/** How far past its limit a result is, as a share of that limit. Worded results come first. */
function distance({ outcome, value, low, high }: Graded): number {
  if (outcome === 'differs') return Infinity;
  const limit = outcome === 'below' ? low : outcome === 'above' ? high : undefined;
  return value === undefined || !limit ? 0 : Math.abs(value - limit) / Math.abs(limit);
}

export const hasSummary = (comparisons: Comparison[] | undefined) => !!comparisons?.some((c) => c.level);

/** The report at a glance: what stands out, where in the body, then the rest. */
export function LabSummary({ comparisons }: { comparisons: Comparison[] }) {
  const [chosen, setChosen] = useState<BodyArea | null>(null);
  const graded = comparisons.filter((c): c is Graded => !!c.level).sort((a, b) => distance(b) - distance(a));
  const unsettled = comparisons.filter((c) => !c.level).length;
  const count = (level: Level) => graded.filter((c) => c.level === level).length;

  const levels: AreaLevels = {};
  for (const { area = 'general', level } of graded) {
    const known = levels[area];
    levels[area] = { count: (known?.count ?? 0) + 1, level: known && RANK[known.level] >= RANK[level] ? known.level : level };
  }
  const onBody = Object.keys(levels).some((a) => a !== 'general');
  const shown = chosen ? graded.filter((c) => (c.area ?? 'general') === chosen) : graded;
  const attention = count('attention');

  return (
    <div className="mt-5 rounded-3xl bg-canvas p-4 sm:p-6">
      <h3 className="text-xl font-medium">
        {attention > 0
          ? `${attention} of ${graded.length} results ${attention === 1 ? 'needs' : 'need'} attention`
          : count('borderline') > 0 ? 'Nothing is far outside its range' : 'All compared results are within range'}
      </h3>
      <div className="mt-4 flex h-3 gap-1 overflow-hidden rounded-full" aria-hidden>
        {GROUPS.map(({ level }) => count(level) > 0 && <span key={level} className="rounded-full" style={{ flexGrow: count(level), background: LEVEL_COLOR[level] }} />)}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {GROUPS.map(({ level, title, icon: Icon, text }) => (
          <li key={level} className={`flex items-center gap-1.5 font-medium ${text}`}><Icon size={16} aria-hidden /> {count(level)} {level === 'attention' && count(level) !== 1 ? 'need attention' : title.toLowerCase()}</li>
        ))}
      </ul>

      <div className={`mt-6 grid gap-8 ${onBody ? 'md:grid-cols-2' : ''}`}>
        {onBody && (
          <div className="md:sticky md:top-24 md:self-start">
            <BodyMap levels={levels} chosen={chosen} onChoose={setChosen} />
            <p className="mt-2 text-center text-sm text-muted">Choose a point to see its results</p>
          </div>
        )}
        <div className="min-w-0 space-y-6" aria-live="polite">
          {chosen && chosen !== 'general' && (
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">{PLACES[chosen].label}</p>
              <button type="button" onClick={() => setChosen(null)} className="btn btn-quiet h-9 px-4 text-sm">Show all</button>
            </div>
          )}
          {GROUPS.map((g) => <Group key={`${g.level}-${chosen}`} {...g} results={shown.filter((c) => c.level === g.level)} open={g.level !== 'normal' || !!chosen || attention + count('borderline') === 0} />)}
        </div>
      </div>

      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        {unsettled > 0 && `${unsettled} ${unsettled === 1 ? 'result' : 'results'} could not be compared and ${unsettled === 1 ? 'is' : 'are'} not counted here; see the table below. `}
        Each result is compared only with the range printed on this report. Borderline means the report’s own borderline band, or close to a limit.
        Links are general reading from public health services, not advice for your case. This is not a diagnosis: please discuss the results with your doctor.
      </p>
    </div>
  );
}

function Group({ title, icon: Icon, text, soft, level, results, open: openAtFirst }: (typeof GROUPS)[number] & { results: Graded[]; open: boolean }) {
  const [open, setOpen] = useState(openAtFirst);
  const id = useId();
  if (results.length === 0) return null;
  return (
    <section>
      <h4>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={`flex min-h-10 w-full items-center gap-2 rounded-full px-4 font-medium ${soft} ${text}`}>
          <Icon size={18} aria-hidden /> {title} <span className="ml-auto">{results.length}</span>
          <ChevronDown size={18} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h4>
      {open && <ul id={id} className="mt-1 divide-y divide-line">{results.map((c) => <Result key={`${c.table}-${c.row}`} result={c} level={level} text={text} />)}</ul>}
    </section>
  );
}

function Result({ result, level, text }: { result: Graded; level: Level; text: string }) {
  const { outcome, low, high } = result;
  const links = healthLinks(result);
  const what = outcome === 'differs' ? `Expected: ${result.reference}` : result.close ? 'Close to the limit' : outcome === 'below' ? 'Below range' : outcome === 'above' ? 'Above range' : '';
  return (
    <li className="px-1 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words">{result.test}</span>
        <span className="shrink-0 text-right"><span className={`text-lg font-medium ${level === 'normal' ? '' : text}`}>{result.result}</span> <span className="text-sm text-muted">{result.unit}</span></span>
      </div>
      <Gauge result={result} level={level} />
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
        <span className={level === 'normal' ? '' : `font-medium ${text}`}>{what}</span>
        {(low !== undefined || high !== undefined) && <span>Range {low === undefined ? `up to ${high}` : high === undefined ? `from ${low}` : `${low} to ${high}`}{result.assumesNotPregnant && ', if not pregnant'}</span>}
      </p>
      {links.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 text-brand underline underline-offset-3">{l.text} <ExternalLink size={13} aria-hidden /></a></li>)}
        </ul>
      )}
    </li>
  );
}

/** Where the result falls: the green part is the range. Results far outside sit at the end. */
function Gauge({ result: { value, low, high }, level }: { result: Graded; level: Level }) {
  if (value === undefined || (low === undefined && high === undefined)) return null;
  const width = low !== undefined && high !== undefined ? high - low : Math.abs(high ?? low!);
  if (!(width > 0)) return null;
  const from = low === undefined ? Math.min(0, high! - width) : low - width / 2;
  const to = high === undefined ? low! + width : high + width / 2;
  const at = (n: number) => Math.min(97, Math.max(3, ((n - from) / (to - from)) * 100));
  const start = low === undefined ? 0 : at(low);
  const end = high === undefined ? 100 : at(high);
  return (
    <div className="relative mt-2.5 h-2 rounded-full bg-line" aria-hidden>
      <span className="absolute inset-y-0 rounded-full bg-good/35" style={{ left: `${start}%`, width: `${end - start}%` }} />
      <span className="absolute top-1/2 size-4 -translate-1/2 rounded-full border-[3px] border-canvas shadow-float" style={{ left: `${at(value)}%`, background: LEVEL_COLOR[level] }} />
    </div>
  );
}
