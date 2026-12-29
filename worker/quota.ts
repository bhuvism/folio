import type { Env } from './env.ts';

/** Takes one upload from today's allowance. Each step is a single atomic statement. */
export async function takeQuota(env: Env, userId: string): Promise<'ok' | 'user' | 'global'> {
  const day = new Date().toISOString().slice(0, 10);
  // The user's limit first, so one user cannot use up everybody's.
  if (!(await take(env, day, userId, Number(env.USER_DAILY_UPLOADS)))) return 'user';
  if (!(await take(env, day, '*', Number(env.GLOBAL_DAILY_UPLOADS)))) return 'global';
  return 'ok';
}

/** Claims are counted apart, so the public's uploads and the team's cannot use up each other's. */
export const takeClaim = (env: Env, userId: string): Promise<boolean> =>
  take(env, new Date().toISOString().slice(0, 10), `claims:${userId}`, Number(env.USER_DAILY_CLAIMS));

async function take(env: Env, day: string, scope: string, limit: number): Promise<boolean> {
  if (!(limit > 0)) return false; // a missing or broken limit closes uploads
  const { meta } = await env.DB.prepare(
    `INSERT INTO daily_usage (day, scope, uploads) VALUES (?1, ?2, 1)
     ON CONFLICT (day, scope) DO UPDATE SET uploads = uploads + 1 WHERE uploads < ?3`,
  ).bind(day, scope, limit).run();
  return meta.changes > 0;
}
