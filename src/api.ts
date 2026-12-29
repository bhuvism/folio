import type {
  AppConfig, ClaimDetail, ClaimListItem, ClaimReview, ClaimTariff, DocumentDetail, DocumentSummary, Job, TariffDetail, TariffSummary, User,
} from '../shared/types.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: { id?: string } = {}) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError('You seem to be offline. Please try again.', 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string; id?: string };
  if (res.status === 401 && /^\/(documents|tariffs|claims)/.test(path)) location.assign('/signin'); // session ended
  if (!res.ok) throw new ApiError(body.error ?? 'Something went wrong. Please try again.', res.status, body);
  return body as T;
}

const json = (body: unknown, method = 'POST'): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const api = {
  config: () => call<AppConfig>('/config'),
  me: () => call<{ user: User | null }>('/me').then((r) => r.user),
  signInWithGoogle: (credential: string) => call<{ user: User }>('/auth/google', json({ credential })).then((r) => r.user),
  signInAsTestUser: (as = '') => call<{ user: User }>(`/auth/dev?as=${as}`, json({})).then((r) => r.user),
  signOut: () => call<{ next: string }>('/auth/signout', json({})).then((r) => r.next),
  list: () => call<{ documents: DocumentSummary[] }>('/documents').then((r) => r.documents),
  get: (id: string) => call<DocumentDetail>(`/documents/${encodeURIComponent(id)}`),
  jobs: (id: string, page: number) => call<{ jobs: Job[] }>(`/documents/${encodeURIComponent(id)}/jobs?page=${page}`).then((r) => r.jobs),
  remove: (id: string) => call(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  upload: (file: File) =>
    call<{ id: string }>(`/documents?consent=yes&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }),
  claims: {
    list: () => call<{ claims: ClaimListItem[] }>('/claims').then((r) => r.claims),
    get: (id: string) => call<ClaimDetail>(`/claims/${encodeURIComponent(id)}`),
    add: (bill: File, both: boolean) =>
      call<{ id: string }>(`/claims?consent=yes&both=${both ? 'yes' : 'no'}&name=${encodeURIComponent(bill.name)}`, { method: 'POST', body: bill }),
    addLetter: (id: string, letter: File) => call(`/claims/${id}/letter?name=${encodeURIComponent(letter.name)}`, { method: 'POST', body: letter }),
    tariffs: (date: string) => call<{ tariffs: ClaimTariff[] }>(`/claims/tariffs?date=${encodeURIComponent(date)}`).then((r) => r.tariffs),
    check: (id: string, review: ClaimReview) => call(`/claims/${id}/check`, json(review)),
    decide: (id: string, line: string, choice: string | null) => call(`/claims/${id}/lines`, json({ line, choice }, 'PUT')),
    remove: (id: string) => call(`/claims/${id}`, { method: 'DELETE' }),
  },
  tariffs: {
    list: () => call<{ tariffs: TariffSummary[] }>('/tariffs').then((r) => r.tariffs),
    get: (id: string) => call<TariffDetail>(`/tariffs/${encodeURIComponent(id)}`),
    upload: (file: File) => call<{ id: string }>(`/tariffs?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }),
    applicable: (query: Record<string, string>) => call<{ tariff: TariffSummary | null }>(`/tariffs/applicable?${new URLSearchParams(query)}`).then((r) => r.tariff),
    saveDetails: (id: string, details: Record<string, string>) => call(`/tariffs/${id}/details`, json(details, 'PUT')),
    saveRate: (id: string, rate: string | null, fields: Record<string, string>) =>
      call(`/tariffs/${id}/rates${rate ? `/${rate}` : ''}`, json(fields, rate ? 'PUT' : 'POST')),
    removeRate: (id: string, rate: string) => call(`/tariffs/${id}/rates/${rate}`, { method: 'DELETE' }),
    addRule: (id: string, text: string) => call(`/tariffs/${id}/rules`, json({ text })),
    removeRule: (id: string, rule: string) => call(`/tariffs/${id}/rules/${rule}`, { method: 'DELETE' }),
    approve: (id: string, revision: number) => call(`/tariffs/${id}/approve`, json({ revision })),
    reject: (id: string, reason: string) => call(`/tariffs/${id}/reject`, json({ reason })),
  },
};
