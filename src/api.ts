import type { AppConfig, DocumentDetail, DocumentSummary, Job, User } from '../shared/types.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError('You seem to be offline. Please try again.', 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401 && path.startsWith('/documents')) location.assign('/signin'); // session ended
  if (!res.ok) throw new ApiError(body.error ?? 'Something went wrong. Please try again.', res.status);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export const api = {
  config: () => call<AppConfig>('/config'),
  me: () => call<{ user: User | null }>('/me').then((r) => r.user),
  signInWithGoogle: (credential: string) => call<{ user: User }>('/auth/google', json({ credential })).then((r) => r.user),
  signInAsTestUser: () => call<{ user: User }>('/auth/dev', json({})).then((r) => r.user),
  signOut: () => call<{ next: string }>('/auth/signout', json({})).then((r) => r.next),
  list: () => call<{ documents: DocumentSummary[] }>('/documents').then((r) => r.documents),
  get: (id: string) => call<DocumentDetail>(`/documents/${encodeURIComponent(id)}`),
  jobs: (id: string, page: number) => call<{ jobs: Job[] }>(`/documents/${encodeURIComponent(id)}/jobs?page=${page}`).then((r) => r.jobs),
  remove: (id: string) => call(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  upload: (file: File) =>
    call<{ id: string }>(`/documents?consent=yes&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file }),
};
