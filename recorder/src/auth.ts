import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { errText, log } from './log.js';

// Supabase access-token check, network-free except the JWKS download.
// Only asymmetric tokens (ES256 = ECC P-256, or RS256) signed by one of the project's published public keys
// (SUPABASE_URL/auth/v1/.well-known/jwks.json) pass; there is no shared secret and HS256 is always rejected.
// Only signed-in users (role "authenticated") pass.
export type AuthResult = { ok: true; sub: string } | { ok: false; reason: string };
export type KeyLookup = (kid: string | undefined, alg: string) => Promise<KeyObject | null>;
export type VerifyOptions = { keys: KeyLookup; issuer?: string; now?: number };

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
    if (alg === 'ES256' || alg === 'RS256') {
      const key = await o.keys(header.kid, alg);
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

/**
 * Caches the project's public signing keys (fetched over HTTPS). Refreshes every 10 minutes and immediately when a
 * token names a key id not in the cache, so a key rotation works without a redeploy. Concurrent refreshes share one
 * request, and unknown-key refreshes run at most once per `minGapMs` so junk tokens cannot flood Supabase.
 * When a fetch fails the cached keys are dropped: every token is rejected until the key set loads again.
 */
export class JwksKeys {
  private keys = new Map<string, KeyObject>();
  private loadedAt = 0;
  private lastTry = 0;
  private loading: Promise<void> | null = null;
  constructor(
    private readonly url: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly opts: { refreshMs?: number; minGapMs?: number } = {},
  ) {
    if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url)) throw new Error('JWKS URL must use HTTPS');
  }

  lookup: KeyLookup = async (kid, alg) => {
    const refreshMs = this.opts.refreshMs ?? 600_000, minGapMs = this.opts.minGapMs ?? 5_000;
    const expired = this.loadedAt > 0 && this.now() - this.loadedAt > refreshMs; // periodic refresh
    const unknown = !kid || !this.keys.has(kid); // also true while no key set is loaded
    if (this.loading) await this.loading;
    else if (expired || (unknown && this.now() - this.lastTry >= minGapMs)) await this.refresh();
    const key = kid ? this.keys.get(kid) : this.keys.size === 1 ? [...this.keys.values()][0] : undefined;
    if (!key) return null;
    // The key type must match the token's algorithm (EC for ES256, RSA for RS256).
    return (alg === 'ES256' && key.asymmetricKeyType === 'ec') || (alg === 'RS256' && key.asymmetricKeyType === 'rsa') ? key : null;
  };

  private refresh(): Promise<void> {
    if (!this.loading) this.loading = (async () => {
      this.lastTry = this.now();
      try {
        const res = await this.fetchFn(this.url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json() as { keys?: (Record<string, unknown> & { kid?: string })[] };
        const next = new Map<string, KeyObject>();
        for (const jwk of body.keys ?? []) {
          if (!jwk.kid || (jwk['kty'] !== 'EC' && jwk['kty'] !== 'RSA')) continue; // public asymmetric keys only
          next.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
        }
        if (!next.size) throw new Error('key set has no usable public keys');
        this.keys = next; this.loadedAt = this.now();
      } catch (e) {
        this.keys = new Map(); this.loadedAt = 0; // fail closed: no keys, every token rejected
        log.error('history: could not load Supabase signing keys', { url: this.url, error: errText(e) });
      }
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
