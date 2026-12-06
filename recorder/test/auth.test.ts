import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { originAllowed, verifySupabaseToken } from '../src/auth.js';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export function es256(claims: Record<string, unknown>, kid = 'k1'): string {
  const h = b64(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' })), p = b64(JSON.stringify(claims));
  return `${h}.${p}.${b64(sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }))}`;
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
  it('accepts a valid HS256 token with the JWT secret', async () => {
    expect((await verifySupabaseToken(hs256(good, 's3cret'), { hsSecret: 's3cret', now })).ok).toBe(true);
    expect((await verifySupabaseToken(hs256(good, 'other'), { hsSecret: 's3cret', now })).ok).toBe(false);
  });
  it('rejects expired, tampered, anonymous-key, wrong-issuer and unknown-key tokens', async () => {
    expect(await verifySupabaseToken(es256({ ...good, exp: now / 1000 - 120 }), opts)).toEqual({ ok: false, reason: 'token expired' });
    const [h, , s] = es256(good).split('.');
    expect((await verifySupabaseToken(`${h}.${b64(JSON.stringify({ ...good, sub: 'admin' }))}.${s}`, opts)).ok).toBe(false);
    expect((await verifySupabaseToken(es256({ ...good, role: 'anon' }), opts)).ok).toBe(false);
    expect((await verifySupabaseToken(es256({ ...good, iss: 'https://evil/auth/v1' }), opts)).ok).toBe(false);
    expect((await verifySupabaseToken(es256(good, 'k2'), opts)).ok).toBe(false);
    expect((await verifySupabaseToken('not-a-token', opts)).ok).toBe(false);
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
