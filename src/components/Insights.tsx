import { BriefcaseBusiness, CalendarPlus, CircleAlert, CircleCheck, Clock3, ExternalLink, LoaderCircle, PenLine, Search, Sparkles, ThumbsUp, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { DocumentInsights, Job, ResumeInsights, Segment } from '../../shared/types.ts';
import { api } from '../api.ts';
import { calendarEvent, daysUntil, isDate, longDate, span, when } from '../dates.ts';
import type { Link } from '../health-links.ts';
import { nextSteps } from '../next-steps.ts';
import { ErrorNote } from './ui.tsx';

const SOON = 90;
const SURE = 0.75;

/** What the document means for its owner. The card depends on the kind of document. */
export function Insights({ segment, name, documentId }: { segment: Segment; name: string; documentId: string }) {
  const { insights, fields } = segment;
  if (insights?.kind === 'resume') return <Resume resume={insights} documentId={documentId} page={segment.pages[0]} />;
  if (insights?.kind === 'document') return <Explained insights={insights} segment={segment} name={name} />;
  const { links, tips } = nextSteps(segment);
  if (!isDate(fields?.expiry_date?.value) && links.length + tips.length === 0) return null;
  return <Card><Validity segment={segment} name={name} /><Tips tips={tips} /><Links links={links} /></Card>;
}

const Card = ({ children }: { children: ReactNode }) => <div className="mt-5 space-y-6 rounded-3xl bg-canvas p-4 sm:p-6">{children}</div>;

const STATE = {
  over: { icon: CircleAlert, text: 'text-bad', soft: 'bg-bad-soft', bar: 'var(--color-bad)' },
  soon: { icon: Clock3, text: 'text-warn', soft: 'bg-warn-soft', bar: 'var(--color-amber)' },
  fine: { icon: CircleCheck, text: 'text-good', soft: 'bg-good-soft', bar: 'var(--color-good)' },
};

/** How long an ID stays valid, on a line from its issue to its expiry. */
function Validity({ segment: { fields }, name }: { segment: Segment; name: string }) {
  const expiry = fields?.expiry_date;
  if (!isDate(expiry?.value)) return null;
  const days = daysUntil(expiry.value);
  const { icon: Icon, text, soft, bar } = STATE[days < 0 ? 'over' : days <= SOON ? 'soon' : 'fine'];
  const issued = fields?.issue_date?.value;
  const total = isDate(issued) ? days - daysUntil(issued) : 0;
  const used = total > 0 ? Math.min(100, Math.max(0, ((total - days) / total) * 100)) : null;
  return (
    <div>
      <div className="flex items-center gap-4">
        <span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${soft} ${text}`} aria-hidden><Icon size={28} /></span>
        <div>
          <h3 className="text-2xl font-medium">{days < 0 ? `Expired ${when(days)}` : days <= 1 ? `Expires ${when(days)}` : `Valid for ${span(days)} more`}</h3>
          <p className="text-muted">{days < 0 ? 'It ended on' : 'Until'} {longDate(expiry.value)}</p>
        </div>
      </div>
      {used !== null && isDate(issued) && (
        <div className="mt-5">
          <div className="relative h-3 rounded-full bg-line" aria-hidden>
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${used}%`, background: bar }} />
            <span className="absolute top-1/2 size-5 -translate-1/2 rounded-full border-4 border-canvas shadow-float" style={{ left: `${Math.min(98, Math.max(2, used))}%`, background: bar }} />
          </div>
          <p className="mt-2 flex justify-between text-sm text-muted"><span>Issued {longDate(issued)}</span><span>Expires {longDate(expiry.value)}</span></p>
        </div>
      )}
      {(expiry.confidence ?? 1) < SURE && <p className="mt-3 text-sm font-medium text-warn">The date was hard to read. Please check it against the document.</p>}
      {days > 1 && <div className="mt-4"><AddToCalendar title={`${name} expires`} date={expiry.value} days={days} remind={30} /></div>}
    </div>
  );
}

/** Made in the browser: the reminder outlives the document, which is deleted after some days. */
function AddToCalendar({ title, date, days, remind }: { title: string; date: string; days: number; remind: number }) {
  const save = () => {
    const url = URL.createObjectURL(new Blob([calendarEvent(title, date, Math.min(remind, Math.max(1, days - 1)))], { type: 'text/calendar' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${title.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.ics` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <button type="button" onClick={save} aria-label={`Add to calendar: ${title}`} className="btn btn-quiet h-10 border border-line px-4 text-sm"><CalendarPlus size={17} aria-hidden /> Add to calendar</button>;
}

function Explained({ insights, segment, name }: { insights: DocumentInsights; segment: Segment; name: string }) {
  const { summary, amounts, actions, partial } = insights;
  const dates = insights.dates.map((d) => ({ ...d, days: daysUntil(d.date) })).sort((a, b) => a.date.localeCompare(b.date));
  const next = dates.find((d) => d.role !== 'other' && d.days >= 0);
  const { links, tips } = nextSteps(segment);
  if (!summary && dates.length + amounts.length + actions.length + links.length === 0) return null;
  return (
    <Card>
      <div>
        <h3 className="flex items-center gap-2 text-sm font-medium text-brand"><Sparkles size={16} aria-hidden /> At a glance</h3>
        {summary && <p className="mt-2 text-lg leading-relaxed">{summary}</p>}
      </div>
      {next && (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl p-4 ${next.days <= 30 ? 'bg-warn-soft text-warn' : 'bg-brand-soft text-brand-strong'}`}>
          <Clock3 size={24} aria-hidden />
          <p className="min-w-0 flex-1 basis-40"><span className="block text-lg font-medium">{next.label}: {when(next.days)}</span><span className="text-sm">{longDate(next.date)}</span></p>
          {next.days > 1 && <AddToCalendar title={`${name}: ${next.label}`} date={next.date} days={next.days} remind={next.role === 'expiry' ? 30 : 3} />}
        </div>
      )}
      {amounts.length > 0 && (
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          {amounts.map((a) => <div key={a.label + a.value}><dt className="text-sm text-muted">{a.label}</dt><dd className="text-xl font-medium">{a.value}</dd></div>)}
        </dl>
      )}
      {actions.length > 0 && (
        <Part icon={CircleCheck} title="What it asks of you">
          <ul className="space-y-2">{actions.map((a) => <li key={a} className="flex gap-2.5"><span className="mt-2 size-2 shrink-0 rounded-full bg-brand" aria-hidden />{a}</li>)}</ul>
        </Part>
      )}
      {dates.length > (next ? 1 : 0) && (
        <Part icon={Clock3} title="Dates">
          <ul className="divide-y divide-line">
            {dates.map((d) => (
              <li key={d.label + d.date} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span className="text-muted">{d.label}</span>
                <span className="font-medium">{longDate(d.date)}{d.role !== 'other' && <span className="font-normal text-muted"> · {when(d.days)}</span>}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <Tips tips={tips} /><Links links={links} />
      <Note>Written by AI from this document{partial && ', using only its first pages'}. Check important details against the original.</Note>
    </Card>
  );
}

const VERDICT: Record<ResumeInsights['verdict'], { title: string; icon: LucideIcon; style: string }> = {
  strong: { title: 'This is a strong resume', icon: ThumbsUp, style: 'bg-good-soft text-good' },
  good: { title: 'A good base, with room to shine', icon: Sparkles, style: 'bg-brand-soft text-brand-strong' },
  needs_work: { title: 'It undersells you. Here is how to fix it', icon: PenLine, style: 'bg-warn-soft text-warn' },
};
const LEVEL: Record<ResumeInsights['level'], string> = { early: 'someone early in their career', mid: 'a mid-level role', senior: 'a senior role' };

function Resume({ resume, documentId, page }: { resume: ResumeInsights; documentId: string; page: number }) {
  const { title, icon: Icon, style } = VERDICT[resume.verdict];
  return (
    <Card>
      <div className="flex gap-4">
        <span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${style}`} aria-hidden><Icon size={26} /></span>
        <div>
          <h3 className="text-2xl font-medium">{title}</h3>
          <p className="mt-1 text-muted">{resume.months !== null && `${experience(resume.months)} of experience, so `}{resume.months === null ? 'Judged' : 'judged'} as {LEVEL[resume.level]}.</p>
        </div>
      </div>
      {resume.summary && <p className="text-lg leading-relaxed">{resume.summary}</p>}
      <Career roles={resume.roles} />
      {resume.strengths.length > 0 && (
        <Part icon={ThumbsUp} title="What works well">
          <ul className="space-y-4">
            {resume.strengths.map((s) => <li key={s.quote}><p>{s.point}</p><p className="mt-1 text-sm text-good">“{s.quote}”</p></li>)}
          </ul>
        </Part>
      )}
      {resume.improvements.length > 0 && (
        <Part icon={PenLine} title={resume.verdict === 'strong' ? 'Small touches' : 'What to improve'}>
          <ol className="space-y-5">
            {resume.improvements.map((i) => (
              <li key={i.point}>
                <p>{i.point}</p>
                {i.quote && (
                  <dl className="mt-2 overflow-hidden rounded-2xl border border-line text-sm">
                    <div className="px-4 py-3"><dt className="text-muted">Now</dt><dd>{i.quote}</dd></div>
                    {i.rewrite && <div className="bg-good-soft px-4 py-3"><dt className="text-good">Try</dt><dd><Blanks text={i.rewrite} /></dd></div>}
                  </dl>
                )}
              </li>
            ))}
          </ol>
          {resume.improvements.some((i) => i.rewrite) && <p className="mt-4 text-sm text-muted">Fill in the marked blanks with your own facts, and use a rewrite only if it is true for you.</p>}
        </Part>
      )}
      {resume.search.titles.length > 0 && <Jobs resume={resume} documentId={documentId} page={page} />}
      <Note>Written by AI from the resume’s text{resume.partial && ', using only its first pages'}. Name and contact details were removed first. Layout is not judged.</Note>
    </Card>
  );
}

function experience(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years && `${years} year${years === 1 ? '' : 's'}`, rest && `${rest} month${rest === 1 ? '' : 's'}`].filter(Boolean).join(' ');
}

const Blanks = ({ text }: { text: string }) =>
  text.split(/(\[[^\]]+\])/).map((part, i) => (part.startsWith('[') ? <mark key={i} className="rounded bg-warn-soft px-1 text-warn">{part.slice(1, -1)}</mark> : part));

/** Each job as a bar on one line of years. */
function Career({ roles }: { roles: ResumeInsights['roles'] }) {
  if (roles.length === 0) return null;
  const at = (ym: string) => Number(ym.slice(0, 4)) + (Number(ym.slice(5, 7)) - 1) / 12;
  const now = new Date().getFullYear() + new Date().getMonth() / 12;
  const first = Math.min(...roles.map((r) => at(r.start)));
  const width = Math.max(now - first, 0.5);
  const month = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <Part icon={BriefcaseBusiness} title="Career so far">
      <ul className="space-y-3">
        {[...roles].sort((a, b) => b.start.localeCompare(a.start)).map((r) => (
          <li key={r.title + r.start}>
            <p className="flex flex-wrap justify-between gap-x-4"><span className="font-medium">{r.title}</span><span className="text-sm text-muted">{month(r.start)} to {r.end ? month(r.end) : 'now'}</span></p>
            <div className="mt-1.5 h-2.5 rounded-full bg-line" aria-hidden>
              <div className={`h-full rounded-full ${r.end ? 'bg-brand/45' : 'bg-brand'}`} style={{ marginLeft: `${Math.min(97, ((at(r.start) - first) / width) * 100)}%`, width: `${Math.max(3, (((r.end ? at(r.end) + 1 / 12 : now) - at(r.start)) / width) * 100)}%`, maxWidth: '100%' }} />
            </div>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Jobs({ resume: { search }, documentId, page }: { resume: ResumeInsights; documentId: string; page: number }) {
  const [state, setState] = useState<{ jobs?: Job[]; error?: string; busy?: boolean }>({});
  const place = search.country ? new Intl.DisplayNames(['en'], { type: 'region' }).of(search.country) ?? '' : '';
  const find = () => {
    setState({ busy: true });
    api.jobs(documentId, page).then((jobs) => setState({ jobs }), (err: Error) => setState({ error: err.message }));
  };
  return (
    <Part icon={Search} title="Jobs that fit">
      {!state.jobs && (
        <>
          <p className="text-muted">Searches open remote jobs for {search.titles.map((t) => `“${t}”`).join(' and ')}{place && ` in ${place}`}. Only the job title and country are sent to the job site.</p>
          <button type="button" onClick={find} disabled={state.busy} className="btn btn-primary mt-4">
            {state.busy ? <LoaderCircle size={18} aria-hidden className="animate-spin" /> : <Search size={18} aria-hidden />} {state.busy ? 'Searching' : 'Find matching jobs'}
          </button>
        </>
      )}
      <div aria-live="polite" className="mt-3">
        <ErrorNote>{state.error}</ErrorNote>
        {state.jobs?.length === 0 && <p>No close match among remote jobs right now. Try the searches below.</p>}
        {state.jobs && state.jobs.length > 0 && (
          <>
            <ul className="divide-y divide-line">
              {state.jobs.map((j) => (
                <li key={j.url} className="py-3">
                  <a href={j.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand hover:underline">{j.title}</a>
                  <p className="text-sm text-muted">{[j.company, j.places.join(', ') || 'Anywhere', j.level].filter(Boolean).join(' · ')}</p>
                  {j.skills.length > 0 && <p className="mt-1 text-sm">Mentions your skills: <span className="font-medium text-good">{j.skills.join(', ')}</span></p>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-muted">Remote jobs from <a href="https://himalayas.app" target="_blank" rel="noopener noreferrer" className="text-brand underline">Himalayas</a>, best match first.</p>
          </>
        )}
      </div>
      <p className="mt-4 text-sm text-muted">Office and local jobs: search “{search.titles[0]}” on</p>
      <div className="mt-2"><Links links={jobSites(search.titles[0]!, place, search.country)} /></div>
    </Part>
  );
}

function jobSites(title: string, place: string, country?: string): Link[] {
  const q = encodeURIComponent(title);
  return [
    { text: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?keywords=${q}${place ? `&location=${encodeURIComponent(place)}` : ''}` },
    ...(country === 'IN' ? [
      { text: 'Naukri', url: `https://www.naukri.com/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-jobs` },
      { text: 'Indeed', url: `https://in.indeed.com/jobs?q=${q}` },
    ] : [{ text: 'Indeed', url: `https://www.indeed.com/jobs?q=${q}` }]),
  ];
}

function Part({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return <section><h4 className="mb-3 flex items-center gap-2 text-lg font-medium"><Icon size={19} aria-hidden className="text-brand" /> {title}</h4>{children}</section>;
}

const Note = ({ children }: { children: ReactNode }) => <p className="border-t border-line pt-4 text-sm text-muted">{children}</p>;
const Tips = ({ tips }: { tips: string[] }) => tips.map((t) => <p key={t} className="flex gap-2.5"><Sparkles size={19} aria-hidden className="mt-0.5 shrink-0 text-brand" />{t}</p>);

function Links({ links }: { links: Link[] }) {
  if (links.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet h-10 border border-line px-4 text-sm">{l.text} <ExternalLink size={15} aria-hidden /></a></li>)}
    </ul>
  );
}
