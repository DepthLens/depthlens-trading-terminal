import { HourBuffers } from './archive.js';
import { loadConfig } from './config.js';
import { startHealthServer } from './health.js';
import { errText, log } from './log.js';
import { PairRecorder } from './pair-recorder.js';
import { diffPairs, selectPairs, type ExchangeSymbol, type Ticker } from './pairs.js';
import { getJson } from './rest.js';
import { planRetention, RETENTION_DAYS } from './retention.js';
import { dailyAtUtc } from './scheduler.js';
import { R2Store } from './storage.js';
import { slotOf } from './trades.js';
import { UploadQueue } from './uploader.js';

const HOUR_GRACE_MS = 15_000; // an hour is written 15s after it closes, once its last slot is final

let cfg: ReturnType<typeof loadConfig>;
try { cfg = loadConfig(); }
catch (e) { log.error('recorder cannot start', { error: errText(e) }); process.exit(1); }
const store = new R2Store(cfg.r2);
const uploads = new UploadQueue(store, cfg.prefix);
const buffers = new HourBuffers();
const recorders = new Map<string, PairRecorder>();
const startedAt = Date.now();
let lastPairRefresh: { at: string; pairs: string[] } | null = null;
let lastRetention: { at: string; cutoff: string; deletedObjects: number } | null = null;
let stopping = false;

const onSnapshot = (symbol: string, snap: Parameters<HourBuffers['add']>[1]) => buffers.add(symbol, snap);

async function refreshPairs(): Promise<void> {
  const [info, tickers] = await Promise.all([
    getJson<{ symbols: ExchangeSymbol[] }>(cfg.binanceRest, '/fapi/v1/exchangeInfo', 1),
    getJson<Ticker[]>(cfg.binanceRest, '/fapi/v1/ticker/24hr', 40),
  ]);
  const next = selectPairs(info.symbols, tickers);
  if (next.length < 10) throw new Error(`pair selection returned only ${next.length} pairs; keeping the current set`);
  const { added, removed } = diffPairs(recorders.keys(), next);
  for (const symbol of removed) {
    recorders.get(symbol)?.stop();
    recorders.delete(symbol);
    log.info('pair left the recorded set (stored history kept)', { symbol });
  }
  for (const [i, symbol] of added.entries()) {
    const r = new PairRecorder(symbol, cfg, onSnapshot);
    recorders.set(symbol, r);
    setTimeout(() => { if (recorders.get(symbol) === r) r.start(); }, i * 300); // spread depth snapshot requests
    log.info('pair entered the recorded set', { symbol });
  }
  lastPairRefresh = { at: new Date().toISOString(), pairs: next };
  log.info('recorded set', { pairs: next, added, removed });
}

async function runRetention(): Promise<void> {
  const keys: string[] = [];
  for await (const key of store.list(`${cfg.prefix.replace(/^\/+|\/+$/g, '')}/`)) keys.push(key);
  const plan = planRetention(cfg.prefix, keys, Date.now(), RETENTION_DAYS);
  if (plan.deleteKeys.length) await store.deleteMany(plan.deleteKeys);
  for (const d of plan.days) log.info('retention deleted day', { symbol: d.symbol, day: d.day, objects: d.objects });
  lastRetention = { at: new Date().toISOString(), cutoff: plan.cutoff, deletedObjects: plan.deleteKeys.length };
  log.info('retention done', { keepFrom: plan.cutoff, scanned: keys.length, deleted: plan.deleteKeys.length });
}

async function startPairsWithRetry(): Promise<void> {
  for (let attempt = 0; !stopping; attempt++) {
    try { await refreshPairs(); return; }
    catch (e) { log.error('initial pair selection failed, retrying', { error: errText(e) }); await new Promise(r => setTimeout(r, Math.min(60_000, 5000 * 2 ** attempt))); }
  }
}

// Main 200ms loop: capture each pair's book at every 5s boundary, emit closed slots, hand closed hours to the uploader.
let lastSlot = slotOf(Date.now());
const loop = setInterval(() => {
  const now = Date.now();
  const slot = slotOf(now);
  if (slot !== lastSlot) { lastSlot = slot; for (const r of recorders.values()) r.tick(slot); }
  for (const r of recorders.values()) r.finalize(now);
  for (const batch of buffers.takeClosed(now, HOUR_GRACE_MS)) uploads.enqueue(batch);
}, 200);

const server = startHealthServer(cfg.port, () => {
  const pairs = [...recorders.values()].map(r => r.status());
  const fresh = pairs.filter(p => p.lastSnapshotWrittenAt && Date.now() - Date.parse(p.lastSnapshotWrittenAt) < 60_000).length;
  const warmingUp = Date.now() - startedAt < 180_000;
  return {
    ok: !stopping && (warmingUp || fresh > 0),
    body: {
      status: stopping ? 'stopping' : warmingUp ? 'starting' : fresh === pairs.length ? 'ok' : fresh > 0 ? 'degraded' : 'stalled',
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      memoryMB: Math.round(process.memoryUsage().rss / 1e6),
      pairCount: pairs.length,
      freshPairs: fresh,
      openHours: buffers.stats(),
      uploads: uploads.status(),
      lastPairRefresh, lastRetention,
      pairs,
    },
  };
});

const cancelPairs = dailyAtUtc(0, 5, 'pair refresh', refreshPairs);
const cancelRetention = dailyAtUtc(1, 0, 'retention', runRetention);
const firstRetention = setTimeout(() => runRetention().catch(e => log.error('retention failed', { error: errText(e) })), 60_000);

log.info('recorder starting', { prefix: cfg.prefix, port: cfg.port, bucket: cfg.r2.bucket });
void startPairsWithRetry();

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info('shutting down, writing open hours', { signal });
  clearInterval(loop); clearTimeout(firstRetention); cancelPairs(); cancelRetention();
  for (const r of recorders.values()) r.stop();
  for (const batch of buffers.takeAll()) uploads.enqueue(batch);
  const done = await uploads.drain(25_000);
  if (!done) log.error('shutdown: some hours could not be uploaded before exit', { pending: uploads.pending });
  server.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', e => log.error('unhandled rejection', { error: errText(e) }));
process.on('uncaughtException', e => log.error('uncaught exception', { error: errText(e) }));
