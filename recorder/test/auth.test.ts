import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JwksKeys, originAllowed, verifySupabaseToken } from '../src/auth.js';
import { loadConfig } from '../src/config.js';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }); // an unrelated key pair
export function es256(claims: Record<string, unknown>, kid = 'k1', key: KeyObject = privateKey): string {
  const h = b64(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' })), p = b64(JSON.stringify(claims));
  return `${h}.${p}.${b64(sign('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }))}`;
}
function hs256(claims: Record<string, unknown>, secret: string): string {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64(JSON.stringify(claims));
  return `${h}.${p}.${b64(createHmac('sha256', secret).update(`${h}.${p}`).digest())}`;
}
const now = Date.UTC(2026, 11, 6, 10);
const good = { sub: 'u1', role: 'authenticated', aud: 'authenticated', exp: now / 1000 + 600, iss: 'https://x.supabase.co/auth/v1' };
const keys = async (kid: string | undefined) => (kid === 'k1' ? publicKey : null);
const opts = { keys, issuer: 'https://x.supabase.co/auth/v1', now };

describe('Supabase access token check', () => {
  it('accepts a valid signed-in token (ES256 signing key)', async () => {
    expect(await verifySupabaseToken(es256(good), opts)).toEqual({ ok: true, sub: 'u1' });
  });
  it('always rejects HS256 (shared-secret) tokens, whatever secret signed them', async () => {
    expect(await verifySupabaseToken(hs256(good, 's3cret'), opts)).toEqual({ ok: false, reason: 'unsupported algorithm' });
  });
  it('rejects an expired token', async () => {
    expect(await verifySupabaseToken(es256({ ...good, exp: now / 1000 - 120 }), opts)).toEqual({ ok: false, reason: 'token expired' });
  });
  it('rejects a token with an altered payload or signature', async () => {
    const [h, p, s] = es256(good).split('.') as [string, string, string];
    expect(await verifySupabaseToken(`${h}.${b64(JSON.stringify({ ...good, sub: 'admin' }))}.${s}`, opts)).toEqual({ ok: false, reason: 'bad signature' });
    const flipped = Buffer.from(s, 'base64url'); flipped[5] = (flipped[5] ?? 0) ^ 1;
    expect(await verifySupabaseToken(`${h}.${p}.${b64(flipped)}`, opts)).toEqual({ ok: false, reason: 'bad signature' });
  });
  it('rejects a token signed by an unrelated key, even one claiming a known key id', async () => {
    expect(await verifySupabaseToken(es256(good, 'k1', other.privateKey), opts)).toEqual({ ok: false, reason: 'bad signature' });
    expect(await verifySupabaseToken(es256(good, 'k2'), opts)).toEqual({ ok: false, reason: 'unknown signing key' });
  });
  it('rejects anonymous-key, wrong-issuer and malformed tokens', async () => {
    expect((await verifySupabaseToken(es256({ ...good, role: 'anon' }), opts)).ok).toBe(false);
    expect((await verifySupabaseToken(es256({ ...good, iss: 'https://evil/auth/v1' }), opts)).ok).toBe(false);
    expect((await verifySupabaseToken('not-a-token', opts)).ok).toBe(false);
  });
});

// Offline stand-in for Supabase's JWKS endpoint.
const jwk = (key: KeyObject, kid: string) => ({ ...key.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' });
function fakeJwks() {
  const state = { keys: [jwk(publicKey, 'k1')] as object[], fail: false as false | 'network' | 'http', calls: 0 };
  const fetchFn = (async () => {
    state.calls++;
    if (state.fail === 'network') throw new Error('ECONNREFUSED');
    if (state.fail === 'http') return new Response('down', { status: 503 });
    return new Response(JSON.stringify({ keys: state.keys }), { status: 200 });
  }) as unknown as typeof fetch;
  return { state, fetchFn };
}

describe('published key set (JWKS)', () => {
  const URL = 'https://x.supabase.co/auth/v1/.well-known/jwks.json';
  it('fetches the key set over HTTPS and accepts a valid token signed by it', async () => {
    const { state, fetchFn } = fakeJwks();
    const jwks = new JwksKeys(URL, fetchFn, () => now);
    expect(await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).toEqual({ ok: true, sub: 'u1' });
    expect(await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).toEqual({ ok: true, sub: 'u1' });
    expect(state.calls).toBe(1); // cached
    expect(() => new JwksKeys('http://x.supabase.co/jwks.json', fetchFn)).toThrow(/HTTPS/);
  });
  it('refreshes periodically', async () => {
    const { state, fetchFn } = fakeJwks();
    let t = now;
    const jwks = new JwksKeys(URL, fetchFn, () => t);
    await jwks.lookup('k1', 'ES256');
    t += 11 * 60_000;
    await jwks.lookup('k1', 'ES256');
    expect(state.calls).toBe(2);
  });
  it('picks up a rotated key immediately, without a restart', async () => {
    const { state, fetchFn } = fakeJwks();
    let t = now;
    const jwks = new JwksKeys(URL, fetchFn, () => t);
    expect((await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).ok).toBe(true);
    state.keys = [jwk(publicKey, 'k1'), jwk(other.publicKey, 'k2')]; // Supabase rotates in a new key
    t += 6_000;
    expect(await verifySupabaseToken(es256(good, 'k2', other.privateKey), { ...opts, keys: jwks.lookup })).toEqual({ ok: true, sub: 'u1' });
    expect(state.calls).toBe(2);
  });
  it('does not let junk key ids flood the key endpoint', async () => {
    const { state, fetchFn } = fakeJwks();
    const jwks = new JwksKeys(URL, fetchFn, () => now);
    await Promise.all(Array.from({ length: 20 }, (_, i) => jwks.lookup(`junk${i}`, 'ES256')));
    for (let i = 0; i < 20; i++) await jwks.lookup(`junk${i}`, 'ES256');
    expect(state.calls).toBe(1);
  });
  it('rejects every token when the key set cannot be fetched (network error or HTTP error)', async () => {
    for (const fail of ['network', 'http'] as const) {
      const { state, fetchFn } = fakeJwks();
      let t = now;
      const jwks = new JwksKeys(URL, fetchFn, () => t);
      state.fail = fail;
      expect(await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).toEqual({ ok: false, reason: 'unknown signing key' });
      // A previously loaded key set is dropped when a refresh fails, so nothing is let through.
      state.fail = false; t += 6_000;
      expect((await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).ok).toBe(true);
      state.fail = fail; t += 11 * 60_000;
      expect((await verifySupabaseToken(es256(good), { ...opts, keys: jwks.lookup })).ok).toBe(false);
    }
  });
  it('ignores secret (symmetric) keys published in the set', async () => {
    const { state, fetchFn } = fakeJwks();
    state.keys = [{ kty: 'oct', k: b64('s3cret'), kid: 'h1' }];
    const jwks = new JwksKeys(URL, fetchFn, () => now);
    expect(await jwks.lookup('h1', 'ES256')).toBeNull();
  });
});

describe('no JWT secret anywhere', () => {
  it('the recorder reads no JWT-secret environment variable and documents none', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const files = ['src/config.ts', 'src/index.ts', 'src/auth.ts', '.env.example', 'README.md'];
    for (const f of files) expect(readFileSync(join(root, f), 'utf8')).not.toMatch(/JWT_SECRET|jwtSecret|hsSecret/);
    expect(JSON.stringify(loadConfig({ R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_JWT_SECRET: 'leak' }))).not.toContain('leak');
  });
});

describe('allowed web origins', () => {
  const list = ['https://app.example.com', 'https://*--abc.lovable.app', 'http://localhost:8080'];
  it('allows the app domains, preview subdomains and local development only', () => {
    expect(originAllowed('https://app.example.com', list)).toBe(true);
    expect(originAllowed('https://id-preview--abc.lovable.app', list)).toBe(true);
    expect(originAllowed('http://localhost:8080', list)).toBe(true);
    expect(originAllowed('https://evil.com', list)).toBe(false);
    expect(originAllowed('https://other.lovable.app', list)).toBe(false);
    expect(originAllowed('https://x.evil.com--abc.lovable.app', list)).toBe(false);
    expect(originAllowed('http://localhost:9999', list)).toBe(false);
  });
});
