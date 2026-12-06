import type { IncomingMessage, ServerResponse } from 'node:http';
import { brotliCompress, constants as zc, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { originAllowed, type AuthResult } from './auth.js';
import { baseTicks, CvdAgg, FootprintAgg, ProfileAgg, SnapshotThinner, type TradeWindow } from './history.js';
import { StorageReadError, type HistorySource } from './history-source.js';
import { errText, log } from './log.js';

// Read API for recorded history: GET /api/history/{heatmap|footprint|cvd|profile}?symbol=&from=&to=&…
// Order of checks: origin → token → parameters → capacity. Every failure is a JSON { error } with a status code;
// nothing here can throw into the server, and reads run through a small concurrency limit so recording never waits.
export type ApiDeps = {
  source: HistorySource;
  symbols: () => ReadonlySet<string>;
  verify: ((token: string) => Promise<AuthResult>) | null;
  origins: readonly string[];
  maxRangeMs: number;
  maxRows?: number;
  now?: () => number;
  concurrency?: number;
  queueLimit?: number;
};

const gzipAsync = promisify(gzip), brAsync = promisify(brotliCompress);
const LONG_CACHE = 'private, max-age=86400, immutable';
const SHORT_CACHE = 'private, max-age=5';
const SETTLED_MS = 180_000; // slots can be finalised up to 2 min late (trade backfill); after 3 min a range never changes
const EXPOSE = 'X-Covered-Until, X-Has-More';

class Limiter {
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(private readonly max: number, private readonly queue: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T | 'busy'> {
    if (this.active >= this.max) {
      if (this.waiting.length >= this.queue) return 'busy';
      await new Promise<void>(r => this.waiting.push(r));
    } else this.active++;
    try { return await fn(); }
    finally { const next = this.waiting.shift(); if (next) next(); else this.active--; }
  }
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

function parseTime(v: string | null, name: string): number {
  if (!v) throw new HttpError(400, `${name} is required`);
  const t = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  if (!Number.isFinite(t)) throw new HttpError(400, `${name} is not a valid time`);
  return t;
}
function parseNum(v: string | null, name: string, min: number, max: number, fallback?: number): number {
  if (v === null || v === '') { if (fallback !== undefined) return fallback; throw new HttpError(400, `${name} is required`); }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

export function createHistoryApi(d: ApiDeps): (req: IncomingMessage, res: ServerResponse) => boolean {
  const limiter = new Limiter(d.concurrency ?? 2, d.queueLimit ?? 40);
  const now = d.now ?? Date.now;
  const maxRows = d.maxRows ?? 5000;

  const send = async (req: IncomingMessage, res: ServerResponse, status: number, body: unknown, headers: Record<string, string>) => {
    let buf = Buffer.from(JSON.stringify(body));
    const accept = String(req.headers['accept-encoding'] ?? '');
    const h: Record<string, string> = { 'content-type': 'application/json', vary: 'Origin, Authorization, Accept-Encoding', ...headers };
    if (buf.length > 1024) {
      if (/\bbr\b/.test(accept)) { buf = await brAsync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 5 } }); h['content-encoding'] = 'br'; }
      else if (/\bgzip\b/.test(accept)) { buf = await gzipAsync(buf, { level: 6 }); h['content-encoding'] = 'gzip'; }
    }
    h['content-length'] = String(buf.length);
    if (!res.headersSent) res.writeHead(status, h);
    res.end(buf);
  };

  async function handle(req: IncomingMessage, res: ServerResponse, kind: string, url: URL): Promise<void> {
    const origin = req.headers.origin;
    const cors: Record<string, string> = {};
    if (origin !== undefined) {
      if (!originAllowed(origin, d.origins)) { await send(req, res, 403, { error: 'origin not allowed' }, { 'cache-control': 'no-store' }); return; }
      cors['access-control-allow-origin'] = origin;
      cors['access-control-expose-headers'] = EXPOSE;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info', 'access-control-max-age': '600', vary: 'Origin' }).end();
      return;
    }
    if (req.method !== 'GET') { await send(req, res, 405, { error: 'method not allowed' }, { ...cors, 'cache-control': 'no-store' }); return; }
    const noStore = { ...cors, 'cache-control': 'no-store' };
    if (!d.verify) { await send(req, res, 503, { error: 'history API is not configured' }, noStore); return; }
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ''));
    if (!m?.[1]) { await send(req, res, 401, { error: 'missing access token' }, noStore); return; }
    const auth = await d.verify(m[1]);
    if (!auth.ok) { await send(req, res, 401, { error: `invalid access token: ${auth.reason}` }, noStore); return; }

    let result: { body: unknown; covered: string | null; hasMore?: boolean; to: number };
    try {
      const q = url.searchParams;
      if (kind === 'pairs') { await send(req, res, 200, { pairs: [...d.symbols()] }, { ...cors, 'cache-control': SHORT_CACHE }); return; }
      const symbol = (q.get('symbol') ?? '').toUpperCase();
      if (!d.symbols().has(symbol)) throw new HttpError(400, 'symbol is not recorded');
      if (kind === 'status') {
        const result = await limiter.run(async () => {
          const range = await d.source.range(symbol), t = now(), times: number[] = [];
          for await (const hour of d.source.hours(symbol, t - 3600000, t)) for (const row of hour) {
            const at = Date.parse(row.ts); if (at >= t - 3600000 && at < t) times.push(at);
          }
          times.sort((a,b) => a-b);
          let gaps = 0, maxGapSec = 0;
          for (let i = 1; i < times.length; i++) { const gap = ((times[i] ?? 0) - (times[i-1] ?? 0)) / 1000; if (gap > 15) { gaps++; maxGapSec = Math.max(maxGapSec, gap); } }
          return { range, recorder: { last: range.last, lastHour: times.length, gaps, maxGapSec, lastSource: range.last ? 'binance' : null } };
        });
        if (result === 'busy') { await send(req,res,503,{ error: 'busy' },noStore); return; }
        await send(req,res,200,{ retention: { ...result.range, bytes: 0, budget: 0, perDay: null, oldestRemovedDay: null, warning: null }, recorder: result.recorder }, { ...cors, 'cache-control': SHORT_CACHE });
        return;
      }
      const from = parseTime(q.get('from'), 'from'), to = parseTime(q.get('to'), 'to');
      if (!(to > from)) throw new HttpError(400, 'to must be after from');
      if (to - from > d.maxRangeMs) throw new HttpError(400, `range longer than ${Math.round(d.maxRangeMs / 3_600_000)} hours`);
      const t = now();
      const run = async (): Promise<typeof result> => {
        if (kind === 'heatmap') {
          const every = Math.floor(parseNum(q.get('every'), 'every', 5, 3600, 5));
          const offset = Math.floor(parseNum(q.get('offset'), 'offset', 0, 1e6, 0));
          const limit = Math.floor(parseNum(q.get('limit'), 'limit', 1, maxRows, 1000));
          const thin = new SnapshotThinner(from, to, every, offset, limit);
          outer: for await (const hour of d.source.hours(symbol, from, to)) for (const s of hour) if (!thin.feed(s)) break outer;
          return { body: thin.rows, covered: thin.coveredUntil(t), hasMore: thin.hasMore, to };
        }
        let agg: { window: TradeWindow; result(): { cutoff: string | null } };
        if (kind === 'cvd') agg = new CvdAgg(from, to, t);
        else {
          let bin: number;
          if (q.get('bin') !== null) bin = parseNum(q.get('bin'), 'bin', 1e-9, 1e9);
          else if (kind === 'footprint' && q.get('tick') !== null) bin = parseNum(q.get('tick'), 'tick', 1e-9, 1e6) * baseTicks(parseNum(q.get('minutes'), 'minutes', 1, 10080));
          else throw new HttpError(400, kind === 'footprint' ? 'bin (or tick and minutes) is required' : 'bin is required');
          agg = kind === 'footprint' ? new FootprintAgg(from, to, bin, t) : new ProfileAgg(from, to, bin, t);
        }
        // Trades of a snapshot up to 5 s before `from` can fall inside the range (ts + second).
        for await (const hour of d.source.hours(symbol, from - 5000, to)) for (const s of hour) agg.window.feed(s);
        const body = agg.result();
        return { body, covered: body.cutoff, to };
      };
      const out = await limiter.run(run);
      if (out === 'busy') { await send(req, res, 503, { error: 'busy, retry shortly' }, { ...noStore, 'retry-after': '2' }); return; }
      result = out;
    } catch (e) {
      if (e instanceof HttpError) { await send(req, res, e.status, { error: e.message }, noStore); return; }
      if (e instanceof StorageReadError) { await send(req, res, 502, { error: 'stored history could not be read, retry shortly' }, { ...noStore, 'retry-after': '5' }); return; }
      throw e;
    }
    const settled = result.to <= now() - SETTLED_MS;
    const headers: Record<string, string> = { ...cors, 'cache-control': settled ? LONG_CACHE : SHORT_CACHE };
    if (result.covered) headers['x-covered-until'] = result.covered;
    if (result.hasMore !== undefined) headers['x-has-more'] = String(result.hasMore);
    await send(req, res, 200, result.body, headers);
  }

  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://recorder');
    const m = /^\/api\/history\/(heatmap|footprint|cvd|profile|pairs|status)\/?$/.exec(url.pathname);
    if (!m?.[1]) {
      if (!url.pathname.startsWith('/api/')) return false;
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'not found' }));
      return true;
    }
    const t0 = Date.now();
    handle(req, res, m[1], url).then(() => {
      const ms = Date.now() - t0;
      if (ms > 3000) log.warn('history: slow request', { path: url.pathname, symbol: url.searchParams.get('symbol'), ms });
    }).catch(e => {
      log.error('history: request failed', { path: url.pathname, error: errText(e) });
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: 'internal error' }));
    });
    return true;
  };
}
