import { ArrowRight, FileSearch, Layers, ShieldCheck, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { Chip, type Tone } from '../components/ui.tsx';
import { useSession } from '../session.tsx';

const STACK: { name: string; pages: number; tone: Tone; bar: string }[] = [
  { name: 'Invoice', pages: 2, tone: 'good', bar: 'bg-good' },
  { name: 'Lab report', pages: 3, tone: 'plum', bar: 'bg-plum' },
  { name: 'ID document', pages: 1, tone: 'warn', bar: 'bg-warn' },
];

export function Landing() {
  const { user, config } = useSession();
  const start = user ? '/documents' : '/signin';

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24">
      <section className="grid items-center gap-12 py-12 lg:grid-cols-[1.05fr_1fr] lg:py-20">
        <div>
          <h1 className="rise text-5xl leading-[1.04] font-medium sm:text-7xl">
            Any document. <span className="text-brand">Clear at a glance.</span>
          </h1>
          <p className="rise mt-6 max-w-lg text-xl leading-relaxed text-muted [animation-delay:80ms]">
            Upload a PDF, scan or photo. Folio tells you what it is, sorts mixed pages and pulls out the details that matter.
          </p>
          <div className="rise mt-9 flex flex-wrap gap-3 [animation-delay:160ms]">
            <Link to={start} className="btn btn-primary h-14 px-7 text-lg">
              Upload a document <ArrowRight size={20} aria-hidden />
            </Link>
            <a href="#how" className="btn btn-quiet h-14 px-7 text-lg">How it works</a>
          </div>
        </div>
        <SortedBundle />
      </section>

      <section id="how" className="scroll-mt-24">
        <h2 className="max-w-xl text-4xl font-medium">From a pile of pages to something you can use</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-6">
          <Card className="md:col-span-4" icon={<Layers />} title="Sorts mixed files" text="Bills, reports, letters and IDs in one PDF are split into separate documents.">
            <div className="flex flex-wrap gap-2">{STACK.map((s) => <Chip key={s.name} tone={s.tone}>{s.name}</Chip>)}</div>
          </Card>
          <Card className="md:col-span-2" icon={<FileSearch />} title="Shows its doubt" text="Anything uncertain is marked for you to check.">
            <Chip tone="warn">Check this value</Chip>
          </Card>
          <Card className="md:col-span-3" icon={<Trash2 />} title={`Gone in ${config.retentionDays} days`} text="Files and results are deleted automatically, or whenever you choose." />
          <Card className="md:col-span-3" icon={<ShieldCheck />} title="Private to your account" text="Other users cannot open your documents. You sign in to see them." />
        </div>
      </section>

      <p className="mt-16 text-sm text-muted">
        Folio reads documents automatically and can make mistakes. Check important details against the original. Results are not medical, legal or financial advice.
      </p>
    </main>
  );
}

function Card({ className, icon, title, text, children }: {
  className: string; icon: React.ReactNode; title: string; text: string; children?: React.ReactNode;
}) {
  return (
    <article className={`flex flex-col justify-between gap-10 rounded-card bg-surface p-6 ${className}`}>
      {children && <div>{children}</div>}
      <div className="flex gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-strong" aria-hidden>{icon}</span>
        <div>
          <h3 className="text-xl font-medium">{title}</h3>
          <p className="mt-1 text-muted">{text}</p>
        </div>
      </div>
    </article>
  );
}

/** Decorative: a six-page file falling into three labelled documents. */
function SortedBundle() {
  return (
    <div aria-hidden className="rise relative rounded-[2.5rem] bg-brand p-6 [animation-delay:200ms] sm:p-9">
      <div className="flex items-center justify-between text-white">
        <span className="font-medium">my-documents.pdf</span>
        <span className="text-white/75">6 pages</span>
      </div>
      <div className="mt-6 space-y-3">
        {STACK.map((doc, i) => (
          <div key={doc.name} className="rise flex items-center gap-4 rounded-3xl bg-canvas p-4" style={{ animationDelay: `${420 + i * 160}ms` }}>
            <div className="flex w-22 shrink-0 gap-1.5">
              {Array.from({ length: doc.pages }, (_, p) => (
                <span key={p} className="flex h-9 w-6.5 flex-col gap-1 rounded-md border border-line bg-surface p-1">
                  <i className={`h-1 w-full rounded-full ${doc.bar}`} />
                  <i className="h-0.5 w-full rounded-full bg-line" />
                  <i className="h-0.5 w-2/3 rounded-full bg-line" />
                </span>
              ))}
            </div>
            <span className="font-medium">{doc.name}</span>
          </div>
        ))}
      </div>
      <div className="rise mt-3 grid grid-cols-2 gap-4 rounded-3xl bg-brand-strong p-5 text-white [animation-delay:950ms]">
        <span><small className="block text-white/75">Invoice total</small>₹ 84,500</span>
        <span><small className="block text-white/75">Report date</small>11 Nov 2026</span>
      </div>
    </div>
  );
}
