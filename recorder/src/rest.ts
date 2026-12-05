import { log } from './log.js';

// Binance REST with a shared request-weight budget (half the 2400/min limit) and a global pause on 429/418.
const BUDGET_PER_MIN = 1200;
let windowStart = 0, used = 0, blockedUntil = 0;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function reserve(weight: number): Promise<void> {
  for (;;) {
    const now = Date.now();
    if (now < blockedUntil) { await sleep(blockedUntil - now); continue; }
    if (now - windowStart >= 60_000) { windowStart = now; used = 0; }
    if (used + weight <= BUDGET_PER_MIN) { used += weight; return; }
    await sleep(windowStart + 60_000 - now + 50);
  }
}

export class RestError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function getJson<T>(base: string, path: string, weight: number): Promise<T> {
  await reserve(weight);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${base}${path}`, { signal: ctrl.signal });
    if (res.status === 429 || res.status === 418) {
      const wait = Math.max(Number(res.headers.get('retry-after') ?? 0) * 1000, res.status === 418 ? 120_000 : 60_000);
      blockedUntil = Date.now() + wait;
      log.warn('Binance rate limit, pausing REST', { status: res.status, waitMs: wait });
      throw new RestError(`Rate limited (${res.status})`, res.status);
    }
    if (!res.ok) throw new RestError(`HTTP ${res.status} for ${path.split('?')[0]}`, res.status);
    return (await res.json()) as T;
  } finally { clearTimeout(timer); }
}
