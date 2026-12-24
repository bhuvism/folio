import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { verifyAccess } from './auth.ts';
import type { Env } from './env.ts';

const env = { ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'this-app' } as Env;
const good = await generateKeyPair('RS256');
const other = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), kid: 'k', alg: 'RS256' }] });

function token(claims: Record<string, unknown>, opts: { iss?: string; aud?: string; exp?: string; key?: CryptoKey } = {}) {
  return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k' })
    .setIssuer(opts.iss ?? 'https://team.cloudflareaccess.com').setAudience(opts.aud ?? 'this-app')
    .setExpirationTime(opts.exp ?? '1h').sign(opts.key ?? good.privateKey);
}
const user = { email: 'Asha@Example.com' };

test('accepts an Access user and keys them by lower-case email', async () => {
  const { who, expiresAt } = await verifyAccess(await token(user), env, keys);
  assert.equal(who.subject, 'access:asha@example.com');
  assert.ok(expiresAt > Date.now() / 1000);
});

test('rejects tokens that are not for a user of this app', async () => {
  for (const bad of [
    '', 'x.y.z',
    await token(user, { aud: 'another-app' }),
    await token(user, { iss: 'https://evil.cloudflareaccess.com' }),
    await token(user, { exp: '-1m' }),
    await token(user, { key: other.privateKey }),
    await token({ common_name: 'service-token', sub: '' }),
  ]) await assert.rejects(verifyAccess(bad, env, keys));
});
