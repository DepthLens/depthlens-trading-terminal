import { createHmac, createPublicKey, timingSafeEqual, verify, type KeyObject } from 'node:crypto';
import { errText, log } from './log.js';

// Supabase access-token check, network-free except the optional JWKS download.
// HS256 tokens are checked with SUPABASE_JWT_SECRET; ES256/RS256 tokens (Supabase signing keys) with the project's
// public keys from SUPABASE_URL/auth/v1/.well-known/jwks.json. Only signed-in users (role "authenticated") pass.
export type AuthResult = { ok: true; sub: string } | { ok: false; reason: string };
export type KeyLookup = (kid: string | undefined, alg: string) => Promise<KeyObject | null>;
export type VerifyOptions = { hsSecret?: string; keys?: KeyLookup; issuer?: string; now?: number };

const b64 = (s: string): Buffer => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const SKEW_S = 30;

export async function verifySupabaseToken(token: string, o: VerifyOptions): Promise<AuthResult> {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed token' };
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string }, claims: Record<string, unknown>;
  try { header = JSON.parse(b64(h).toString('utf8')); claims = JSON.parse(b64(p).toString('utf8')); }
  catch { return { ok: false, reason: 'malformed token' }; }
  const data = Buffer.from(`${h}.${p}`), sig = b64(s);
  const alg = header.alg ?? '';
  let valid = false;
  try {
    if (alg === 'HS256') {
      if (!o.hsSecret) return { ok: false, reason: 'HS256 tokens are not accepted' };
      const want = createHmac('sha256', o.hsSecret).update(data).digest();
      valid = want.length === sig.length && timingSafeEqual(want, sig);
    } else if (alg === 'ES256' || alg === 'RS256') {
      const key = o.keys ? await o.keys(header.kid, alg) : null;
      if (!key) return { ok: false, reason: 'unknown signing key' };
      valid = alg === 'ES256' ? verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig) : verify('sha256', data, key, sig);
    } else return { ok: false, reason: 'unsupported algorithm' };
  } catch { valid = false; }
  if (!valid) return { ok: false, reason: 'bad signature' };
  const now = Math.floor((o.now ?? Date.now()) / 1000);
  const exp = Number(claims['exp']), nbf = claims['nbf'] === undefined ? null : Number(claims['nbf']);
  if (!Number.isFinite(exp) || exp + SKEW_S <= now) return { ok: false, reason: 'token expired' };
  if (nbf !== null && nbf - SKEW_S > now) return { ok: false, reason: 'token not yet valid' };
  const aud = claims['aud'];
  if (!(aud === 'authenticated' || (Array.isArray(aud) && aud.includes('authenticated')))) return { ok: false, reason: 'wrong audience' };
  if (claims['role'] !== 'authenticated') return { ok: false, reason: 'not a signed-in user' };
  if (o.issuer && claims['iss'] !== o.issuer) return { ok: false, reason: 'wrong issuer' };
  const sub = claims['sub'];
  if (typeof sub !== 'string' || !sub) return { ok: false, reason: 'missing subject' };
  return { ok: true, sub };
}

/** Caches the project's public signing keys; refreshes every 10 min and on an unknown key id (at most every 30 s). */
export class JwksKeys {
  private keys = new Map<string, KeyObject>();
  private loadedAt = 0;
  private lastTry = 0;
  private loading: Promise<void> | null = null;
  constructor(private readonly url: string, private readonly fetchFn: typeof fetch = fetch, private readonly now: () => number = Date.now) {}

  lookup: KeyLookup = async (kid) => {
    const stale = this.now() - this.loadedAt > 600_000;
    if ((stale || !kid || !this.keys.has(kid)) && this.now() - this.lastTry > 30_000) await this.refresh();
    if (kid) return this.keys.get(kid) ?? null;
    return this.keys.size === 1 ? [...this.keys.values()][0] ?? null : null;
  };

  private refresh(): Promise<void> {
    if (!this.loading) this.loading = (async () => {
      this.lastTry = this.now();
      try {
        const res = await this.fetchFn(this.url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json() as { keys?: (Record<string, unknown> & { kid?: string })[] };
        const next = new Map<string, KeyObject>();
        for (const jwk of body.keys ?? []) if (jwk.kid) next.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
        this.keys = next; this.loadedAt = this.now();
      } catch (e) { log.error('history: could not load Supabase signing keys', { url: this.url, error: errText(e) }); }
    })().finally(() => { this.loading = null; });
    return this.loading;
  }
}

/** Origin patterns: exact origins, or with one leading "*." wildcard for subdomains (e.g. https://*--abc.lovable.app). */
export function originAllowed(origin: string, patterns: readonly string[]): boolean {
  const o = origin.toLowerCase().replace(/\/+$/, '');
  return patterns.some(p => {
    const pat = p.toLowerCase().trim().replace(/\/+$/, '');
    if (!pat.includes('*')) return pat === o;
    const re = new RegExp('^' + pat.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9-]+') + '$');
    return re.test(o);
  });
}
