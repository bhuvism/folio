import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';
import type { User } from '../shared/types.ts';
import type { Env } from './env.ts';

const COOKIE = 'session';
const SESSION_SECONDS = 7 * 86_400;
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

type Ctx = Context<{ Bindings: Env; Variables: { user: User } }>;

/** Needs both the local-only setting and a localhost address, so it cannot open in production. */
export function devLoginAllowed(c: Ctx): boolean {
  return c.env.DEV_LOGIN === 'true' && new URL(c.req.url).hostname === 'localhost';
}

export function accessEnabled(env: Env): boolean {
  return Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
}

let accessKeys: JWTVerifyGetKey | undefined;

/**
 * Checks the token Cloudflare Access adds once a user has passed its login.
 * The signature alone is not enough: it must also be for this application.
 */
export async function verifyAccess(token: string, env: Env, keys?: JWTVerifyGetKey) {
  const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
  keys ??= accessKeys ??= createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  const { payload } = await jwtVerify(token, keys, {
    issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'], requiredClaims: ['exp'],
  });
  // Service tokens carry no email. Users are keyed by email because Access
  // gives somebody a new id when they are removed and added again.
  if (typeof payload.email !== 'string' || !payload.email) throw new Error('not a user token');
  const email = payload.email.toLowerCase();
  return { who: { subject: `access:${email}`, email, name: email }, expiresAt: payload.exp! };
}

/** The client ID when Google sign-in is switched on and set up, otherwise ''. */
export function googleClientId(env: Env): string {
  return env.GOOGLE_SIGN_IN === 'true' ? env.GOOGLE_CLIENT_ID : '';
}

export async function verifyGoogle(credential: string, clientId: string) {
  const { payload } = await jwtVerify(credential, googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: clientId,
  });
  if (!payload.sub || typeof payload.email !== 'string' || payload.email_verified !== true) {
    throw new Error('incomplete Google identity');
  }
  return { subject: `google:${payload.sub}`, email: payload.email, name: String(payload.name ?? payload.email) };
}

/** `expiresAt` (seconds) ends the session with the login it came from. */
export async function signIn(
  c: Ctx, who: { subject: string; email: string; name: string }, expiresAt = Infinity,
): Promise<User> {
  const user = await c.env.DB.prepare(
    `INSERT INTO users (id, subject, email, name, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (subject) DO UPDATE SET email = excluded.email, name = excluded.name
     RETURNING id, email, name`,
  ).bind(crypto.randomUUID(), who.subject, who.email, who.name, Date.now()).first<User>();

  const now = Math.floor(Date.now() / 1000);
  const until = Math.min(now + SESSION_SECONDS, expiresAt);
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(user!.id)
    .setIssuedAt().setExpirationTime(until).sign(secret(c.env));
  setCookie(c, COOKIE, token, {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: Math.max(0, until - now),
    secure: new URL(c.req.url).protocol === 'https:',
  });
  return user!;
}

export function signOut(c: Ctx): void {
  deleteCookie(c, COOKIE, { path: '/' });
}

export async function currentUser(c: Ctx): Promise<User | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const key = secret(c.env);
  let id: string | undefined;
  try {
    id = (await jwtVerify(token, key, { algorithms: ['HS256'] })).payload.sub;
  } catch {
    return null;
  }
  return c.env.DB.prepare('SELECT id, email, name FROM users WHERE id = ?').bind(id ?? '').first<User>();
}

function secret(env: Env): Uint8Array {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET is missing or too short');
  return new TextEncoder().encode(env.SESSION_SECRET);
}
