import type { Job, ResumeInsights } from '../shared/types.ts';

const SEARCH = 'https://himalayas.app/jobs/api/search';
const SHOWN = 8;

/** The parts of a Himalayas job that are used here. */
interface Listing {
  title: string;
  companyName: string;
  seniority?: string[];
  locationRestrictions?: string[];
  categories?: string[];
  description?: string;
  expiryDate?: number;
  applicationLink: string;
}

const LEVELS: Record<ResumeInsights['level'], RegExp> = { early: /entry|junior|intern/i, mid: /mid/i, senior: /senior|lead|principal|manager|director/i };
/** Words that say little about what a job is. */
const COMMON = new Set(['senior', 'junior', 'lead', 'and', 'the', 'of', 'for', 'manager', 'executive', 'specialist', 'associate', 'assistant', 'officer']);

/**
 * Finds open jobs for a resume. The job service is sent a job title and a
 * country, and nothing else. Its terms: link through applicationLink, name
 * Himalayas as the source, and drop expired jobs.
 */
export async function findJobs(resume: ResumeInsights, apiKey?: string, now = Date.now()): Promise<Job[]> {
  const { titles, country } = resume.search;
  const answers = await Promise.allSettled(titles.map(async (title) => {
    const query = new URLSearchParams({ q: title, limit: '20', ...(country ? { country } : {}) });
    const res = await fetch(`${SEARCH}?${query}`, {
      headers: { Accept: 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      signal: AbortSignal.timeout(10_000),
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': 0 } },
    });
    if (!res.ok) throw new Error(`job search: HTTP ${res.status}`);
    return (await res.json<{ jobs?: Listing[] }>()).jobs ?? [];
  }));
  const found = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []));
  const failed = answers.find((a) => a.status === 'rejected');
  if (failed && found.length === 0) throw failed.reason;
  return rank(found, resume, now);
}

/** Best match first: what the job is, the person's skills it asks for, then its level. */
export function rank(found: Listing[], { search, level }: Pick<ResumeInsights, 'search' | 'level'>, now: number): Job[] {
  const wanted = search.titles.map((t) => words(t));
  const seen = new Set<string>();
  const scored: { score: number; job: Job }[] = [];
  for (const j of found) {
    const id = `${j.title}|${j.companyName}`.toLowerCase();
    if (seen.has(id) || !isHimalayas(j.applicationLink) || (j.expiryDate && j.expiryDate * 1000 < now)) continue;
    seen.add(id);
    const title = new Set(words(j.title));
    const same = Math.max(0, ...wanted.map((w) => (w.length ? w.filter((x) => title.has(x)).length / w.length : 0)));
    const text = `${j.title} ${(j.categories ?? []).join(' ')} ${(j.description ?? '').replace(/<[^>]+>/g, ' ')}`;
    const skills = search.skills.filter((s) => mentions(text, s));
    if (same < 0.5 && skills.length < 3) continue;
    const levels = (j.seniority ?? []).join(' ');
    const fits = LEVELS[level].test(levels);
    if (level === 'early' && LEVELS.senior.test(levels) && !fits) continue;
    scored.push({
      score: same * 4 + Math.min(skills.length, 8) + (fits ? 2 : 0),
      job: {
        title: j.title, company: j.companyName, url: j.applicationLink, skills,
        level: (j.seniority ?? []).join(', '), places: (j.locationRestrictions ?? []).slice(0, 3),
      },
    });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, SHOWN).map((s) => s.job);
}

function isHimalayas(link: string): boolean {
  try {
    const { protocol, hostname } = new URL(link);
    return protocol === 'https:' && hostname === 'himalayas.app';
  } catch {
    return false;
  }
}

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 1 && !COMMON.has(w));

/** Short names such as Go, R or C must match in the same case, or every "go" would count. */
function mentions(text: string, skill: string): boolean {
  const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}+#])`, skill.length <= 3 ? 'u' : 'iu').test(text);
}
