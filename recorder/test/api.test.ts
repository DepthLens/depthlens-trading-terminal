import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHistoryApi } from '../src/api.js';
import { encodeHour, HourBuffers, HOUR_MS, hourOf, objectKey } from '../src/archive.js';
import { verifySupabaseToken } from '../src/auth.js';
import { createAppServer } from '../src/health.js';
import { HistorySource } from '../src/history-source.js';
import { DEFAULT_PAIRS } from '../src/pairs.js';
import type { RecordedSnapshot } from '../src/snapshot.js';
import type { ObjectStore } from '../src/storage.js';
import { UploadQueue } from '../src/uploader.js';
import { es256, publicKey } from './auth.test.js';

// Fixed clock: 10:30:02 UTC. 09:00 is stored, 10:00–10:10 was stored before a restart, 10:10–10:30 is in memory.
const NOW = Date.UTC(2026, 11, 6, 10, 30, 2);
const H = hourOf(NOW), PREV = H - HOUR_MS;
const LAST = Date.UTC(2026, 11, 6, 10, 29, 55); // newest snapshot in memory
const ORIGIN = 'https://depthflow-market-lens.lovable.app';
const ISS = 'https://x.supabase.co/auth/v1';
const token = es256({ sub: 'u1', role: 'authenticated', aud: 'authenticated', exp: NOW / 1000 + 3600, iss: ISS });

export function snapAt(ms: number, price = 100): RecordedSnapshot {
  return {
    ts: new Date(ms).toISOString(), source: 'binance', mid: price, step: 0.01, base: price - 0.75,
    bids: Array.from({ length: 150 }, (_, i) => (i < 75 ? 1000 + i : 0)), asks: Array.from({ length: 150 }, (_, i) => (i >= 75 ? 900 + i : 0)),
    trade_levels: [[price, 1, 0.5, 2, 0], [price + 0.01, 0, 0.25, 1, 2], [price - 0.01, 0.75, 0, 1, 4]],
    high: price + 0.01, low: price - 0.01, close: price, price_points: [[0, price], [2, price + 0.01], [4, price - 0.01]],
  };
}
const slots = (from: number, to: number, price = 100) => { const out: RecordedSnapshot[] = []; for (let t = from; t < to; t += 5000) out.push(snapAt(t, price)); return out; };

export class CountingStore implements ObjectStore {
  files = new Map<string, Buffer>();
  gets: string[] = [];
  async put(key: string, body: Buffer) { this.files.set(key, body); }
  async get(key: string) { this.gets.push(key); return this.files.get(key) ?? null; }
  async *list() { yield* this.files.keys(); }
  async deleteMany(keys: string[]) { for (const k of keys) this.files.delete(k); }
}

let server: Server, base = '', store: CountingStore;
const buffers = new HourBuffers();

beforeAll(async () => {
  store = new CountingStore();
  for (const [i, sym] of DEFAULT_PAIRS.entries()) {
    store.files.set(objectKey('depthlens', sym, PREV), await encodeHour(slots(PREV, H, 100 + i)));
    store.files.set(objectKey('depthlens', sym, H), await encodeHour(slots(H, H + 600_000 + 5000, 100 + i))); // overlaps memory by one slot
    for (const s of slots(H + 600_000, NOW - 2000, 100 + i)) buffers.add(sym, s);
  }
  const source = new HistorySource(store, 'depthlens', { buffered: (s, h) => buffers.peek(s, h), pending: () => [] }, { now: () => NOW });
  const api = createHistoryApi({
    source, symbols: () => new Set(DEFAULT_PAIRS), origins: [ORIGIN, 'http://localhost:8080'], maxRangeMs: 24 * HOUR_MS, now: () => NOW,
    verify: t => verifySupabaseToken(t, { keys: async kid => (kid === 'k1' ? publicKey : null), issuer: ISS, now: NOW }),
  });
  server = createAppServer(() => ({ ok: true, body: { status: 'ok', pairCount: 20 } }), api);
  await new Promise<void>(r => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>(r => server.close(() => r())));

const iso = (ms: number) => new Date(ms).toISOString();
const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(base + path, { headers: { authorization: `Bearer ${token}`, origin: ORIGIN, ...headers } });
const q = (kind: string, from: number, to: number, extra = '', sym = 'BTCUSDT') => `/api/history/${kind}?symbol=${sym}&from=${iso(from)}&to=${iso(to)}${extra}`;

describe('history read API: shapes the web app parses', () => {
  it('heatmap: RecordedSnapshot[] for BTCUSDT', async () => {
    const res = await get(q('heatmap', PREV, PREV + 60_000));
    expect(res.status).toBe(200);
    const rows = await res.json() as RecordedSnapshot[];
    expect(rows).toHaveLength(12);
    expect(Object.keys(rows[0]!).sort()).toEqual(['asks', 'base', 'bids', 'close', 'high', 'low', 'mid', 'price_points', 'source', 'step', 'trade_levels', 'ts']);
    expect(rows[0]!.bids).toHaveLength(150);
    expect(res.headers.get('x-covered-until')).toBe(iso(PREV + 60_000));
  });
  it('footprint: { first, cutoff, minutes: [minuteMs, [[bin, buy, sell]]] } with bin from tick + timeframe', async () => {
    const res = await get(q('footprint', PREV, PREV + 120_000, '&tick=0.01&minutes=1'));
    const body = await res.json() as { first: string; cutoff: string; minutes: [number, [number, number, number][]][] };
    expect(body.first).toBe(iso(PREV)); expect(body.cutoff).toBe(iso(PREV + 120_000));
    expect(body.minutes.map(m => m[0])).toEqual([PREV, PREV + 60_000]);
    const [m0] = body.minutes; // bin 0.05: 99.99 → 1999, 100/100.01 → 2000
    expect(m0![1]).toEqual([[1999, 9, 0], [2000, 12, 9]]);
  });
  it('cvd: { first, cutoff, minutes: [minuteMs, buyCoin, sellCoin, buyQuote, sellQuote] }', async () => {
    const body = await (await get(q('cvd', PREV, PREV + 60_000))).json() as { minutes: number[][]; cutoff: string };
    expect(body.minutes).toEqual([[PREV, 21, 9, 2099.91, 900.03]]);
    expect(body.cutoff).toBe(iso(PREV + 60_000));
  });
  it('profile: { first, cutoff, levels: [price, buy, sell] }', async () => {
    const body = await (await get(q('profile', PREV, PREV + 60_000, '&bin=0.01'))).json() as { levels: number[][] };
    expect(body.levels).toEqual([[99.99, 9, 0], [100, 12, 6], [100.01, 0, 3]]);
  });
});

describe('stored + in-progress stitching', () => {
  it('one continuous heatmap across stored hours, a restart overlap and the hour in memory, no gap or duplicate', async () => {
    const all: RecordedSnapshot[] = [];
    for (let offset = 0; ; offset += 5000) {
      const res = await get(q('heatmap', PREV + 3_000_000, NOW, `&limit=5000&offset=${offset}`));
      all.push(...await res.json() as RecordedSnapshot[]);
      if (res.headers.get('x-has-more') !== 'true') { expect(res.headers.get('x-covered-until')).toBe(iso(LAST + 5000)); break; }
    }
    const times = all.map(s => Date.parse(s.ts));
    expect(times[0]).toBe(PREV + 3_000_000);
    expect(times.at(-1)).toBe(LAST);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBe(5000);
  });
  it('open-range CVD ends at the newest recorded second (the live join point)', async () => {
    const body = await (await get(q('cvd', H, NOW))).json() as { cutoff: string; minutes: number[][] };
    expect(body.cutoff).toBe(iso(LAST + 4000));
    expect(body.minutes.map(m => m[0])).toEqual(Array.from({ length: 30 }, (_, i) => H + i * 60_000));
  });
});

describe('all twenty recorded pairs', () => {
  it('every pair returns data, including XAUUSDT and XAGUSDT', async () => {
    expect(DEFAULT_PAIRS).toContain('XAUUSDT'); expect(DEFAULT_PAIRS).toContain('XAGUSDT');
    for (const sym of DEFAULT_PAIRS) {
      const rows = await (await get(q('heatmap', NOW - 120_000, NOW, '', sym))).json() as RecordedSnapshot[];
      expect(rows.length, sym).toBeGreaterThan(20);
      const cvd = await (await get(q('cvd', PREV, H, '', sym))).json() as { minutes: unknown[] };
      expect(cvd.minutes.length, sym).toBe(60);
    }
  });
});

describe('access control and limits', () => {
  it('rejects a missing, expired or tampered token', async () => {
    expect((await fetch(base + q('cvd', PREV, H), { headers: { origin: ORIGIN } })).status).toBe(401);
    const expired = es256({ sub: 'u1', role: 'authenticated', aud: 'authenticated', exp: NOW / 1000 - 600, iss: ISS });
    expect((await get(q('cvd', PREV, H), { authorization: `Bearer ${expired}` })).status).toBe(401);
    const [h, p, s] = token.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), sub: 'someone-else' })).toString('base64url')}.${s}`;
    expect((await get(q('cvd', PREV, H), { authorization: `Bearer ${forged}` })).status).toBe(401);
  });
  it('rejects an unknown web origin, allows the app and answers its preflight', async () => {
    expect((await get(q('cvd', PREV, H), { origin: 'https://evil.example' })).status).toBe(403);
    const ok = await get(q('cvd', PREV, H), { origin: 'http://localhost:8080' });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:8080');
    const pre = await fetch(base + q('cvd', PREV, H), { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-headers': 'authorization' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
  });
  it('rejects a symbol that is not recorded', async () => {
    expect((await get(q('cvd', PREV, H, '', 'PEPEUSDT'))).status).toBe(400);
  });
  it('rejects a range longer than the maximum', async () => {
    const res = await get(q('cvd', NOW - 25 * HOUR_MS, NOW));
    expect(res.status).toBe(400);
  });
});

describe('caching', () => {
  it('a closed hour gets a long cache lifetime, the hour in progress a short one, both compressed', async () => {
    const closed = await get(q('cvd', PREV, H), { 'accept-encoding': 'gzip' });
    expect(closed.headers.get('cache-control')).toBe('private, max-age=86400, immutable');
    expect(closed.headers.get('content-encoding')).toBe('gzip');
    const open = await get(q('cvd', H, NOW));
    expect(open.headers.get('cache-control')).toBe('private, max-age=5');
  });
  it('reading the same closed hour twice reads storage once', async () => {
    const sym = 'ADAUSDT', key = objectKey('depthlens', sym, PREV);
    const before = store.gets.filter(k => k === key).length;
    await get(q('footprint', PREV, H, '&bin=0.05', sym));
    await get(q('profile', PREV + 600_000, PREV + 1_200_000, '&bin=0.01', sym));
    expect(store.gets.filter(k => k === key).length - before).toBeLessThanOrEqual(1);
    expect(store.gets.filter(k => k === key).length).toBe(1);
  });
});

describe('health endpoint', () => {
  it('still answers as before', async () => {
    const res = await fetch(base + '/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', pairCount: 20 });
    expect((await fetch(base + '/')).status).toBe(200);
    expect((await fetch(base + '/health', { method: 'POST' })).status).toBe(404);
    expect((await fetch(base + '/nope')).status).toBe(404);
  });
});

describe('recording keeps its schedule while serving reads', () => {
  it('ticks stay on time and the hourly file is still written at the boundary', async () => {
    const heavy = new CountingStore();
    const realNow = Date.now(), cur = hourOf(realNow);
    for (let h = 1; h <= 6; h++) heavy.files.set(objectKey('depthlens', 'BTCUSDT', cur - h * HOUR_MS), await encodeHour(slots(cur - h * HOUR_MS, cur - (h - 1) * HOUR_MS)));
    const rec = new HourBuffers();
    let fakeNow = cur + HOUR_MS - 10_000; // ten seconds before the next hour boundary
    const uploads = new UploadQueue(heavy, 'depthlens', () => fakeNow);
    const source = new HistorySource(heavy, 'depthlens', { buffered: (s, h) => rec.peek(s, h), pending: (s, h) => uploads.peek(s, h) }, { cacheBytes: 1 });
    uploads.onUploaded = k => source.invalidate(k);
    const api = createHistoryApi({ source, symbols: () => new Set(['BTCUSDT']), origins: [ORIGIN], maxRangeMs: 24 * HOUR_MS,
      verify: async () => ({ ok: true, sub: 'u' }) });
    const srv = createAppServer(() => ({ ok: true, body: {} }), api);
    await new Promise<void>(r => srv.listen(0, r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    // The recorder's 200 ms loop, simulated: each tick adds a snapshot; we measure how late each tick fires.
    const lags: number[] = []; let expected = Date.now() + 200, ticks = 0;
    const loop = setInterval(() => {
      lags.push(Date.now() - expected); expected += 200; ticks++;
      rec.add('BTCUSDT', snapAt(fakeNow)); fakeNow += 1000;
      for (const b of rec.takeClosed(fakeNow, 0)) uploads.enqueue(b);
    }, 200);
    const reads = Array.from({ length: 30 }, (_, i) => fetch(`${url}/api/history/${['footprint', 'cvd', 'profile'][i % 3]}?symbol=BTCUSDT&from=${iso(cur - 6 * HOUR_MS)}&to=${iso(cur)}&bin=0.05`,
      { headers: { authorization: 'Bearer x', origin: ORIGIN } }).then(r => r.status));
    const statuses = await Promise.all(reads);
    while (ticks < 25) await new Promise(r => setTimeout(r, 50));
    clearInterval(loop);
    await uploads.kick();
    await new Promise<void>(r => srv.close(() => r()));

    expect(statuses.every(s => s === 200)).toBe(true);
    expect(Math.max(...lags)).toBeLessThan(1000); // far inside a 5 s slot
    const key = objectKey('depthlens', 'BTCUSDT', cur);
    expect(heavy.files.has(key)).toBe(true); // the hour that closed during the reads was written
    expect(uploads.pending).toBe(0);
  }, 60_000);
});
