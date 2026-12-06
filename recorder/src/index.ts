import { createHistoryApi } from './api.js';
import { HourBuffers } from './archive.js';
import { JwksKeys, verifySupabaseToken, type KeyLookup } from './auth.js';
import { loadConfig } from './config.js';
import { HistorySource } from './history-source.js';
import { startHealthServer } from './health.js';
import { errText, log } from './log.js';
import { PairRecorder } from './pair-recorder.js';
import { parseConfiguredPairs, resolveActivePairs, type ExchangeSymbol } from './pairs.js';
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
let pairSet: { at: string; source: string; configured: string[]; recording: string[]; unavailable: string[] } | null = null;
let lastRetention: { at: string; cutoff: string; deletedObjects: number } | null = null;
let stopping = false;

// Read API: stored hours from R2 plus what is still in memory (open hour, hours waiting to upload).
const history = new HistorySource(store, cfg.prefix, {
  buffered: (symbol, hour) => buffers.peek(symbol, hour),
  pending: (symbol, hour) => uploads.peek(symbol, hour),
}, { cacheBytes: cfg.api.cacheBytes });
uploads.onUploaded = key => history.invalidate(key);
const recordedSymbols: ReadonlySet<string> = new Set(parseConfiguredPairs(cfg.recordPairs));
const jwks: KeyLookup | undefined = cfg.api.supabaseUrl ? new JwksKeys(`${cfg.api.supabaseUrl}/auth/v1/.well-known/jwks.json`).lookup : undefined;
const verifyToken = cfg.api.supabaseUrl || cfg.api.jwtSecret
  ? (token: string) => verifySupabaseToken(token, {
    ...(cfg.api.jwtSecret ? { hsSecret: cfg.api.jwtSecret } : {}),
    ...(jwks ? { keys: jwks } : {}),
    ...(cfg.api.supabaseUrl ? { issuer: `${cfg.api.supabaseUrl}/auth/v1` } : {}),
  })
  : null;
if (!verifyToken) log.warn('history API disabled: set SUPABASE_URL (and/or SUPABASE_JWT_SECRET) to verify access tokens');
const historyApi = createHistoryApi({ source: history, symbols: () => recordedSymbols, verify: verifyToken, origins: cfg.api.allowedOrigins, maxRangeMs: cfg.api.maxRangeMs });

const onSnapshot = (symbol: string, snap: Parameters<HourBuffers['add']>[1]) => buffers.add(symbol, snap);

async function startPairs(): Promise<void> {
  const desired = parseConfiguredPairs(cfg.recordPairs);
  const info = await getJson<{ symbols: ExchangeSymbol[] }>(cfg.binanceRest, '/fapi/v1/exchangeInfo', 1);
  const { active, unavailable } = resolveActivePairs(desired, info.symbols);
  for (const symbol of unavailable) log.warn('configured pair is not trading on Binance USD-M futures; skipping', { symbol });
  for (const [i, symbol] of active.entries()) {
    const r = new PairRecorder(symbol, cfg, onSnapshot);
    recorders.set(symbol, r);
    setTimeout(() => { if (!stopping) r.start(); }, i * 300); // spread depth snapshot requests
  }
  pairSet = { at: new Date().toISOString(), source: cfg.recordPairs ? 'RECORD_PAIRS' : 'default', configured: desired, recording: active, unavailable };
  log.info('recorded set (fixed for this run)', { source: pairSet.source, count: active.length, pairs: active, unavailable });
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
    try { await startPairs(); return; }
    catch (e) { log.error('could not read Binance pair list, retrying', { error: errText(e) }); await new Promise(r => setTimeout(r, Math.min(60_000, 5000 * 2 ** attempt))); }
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
      history: history.status(),
      pairSet, lastRetention,
      pairs,
    },
  };
}, historyApi);

const cancelRetention = dailyAtUtc(1, 0, 'retention', runRetention);
const firstRetention = setTimeout(() => runRetention().catch(e => log.error('retention failed', { error: errText(e) })), 60_000);

log.info('recorder starting', { prefix: cfg.prefix, port: cfg.port, bucket: cfg.r2.bucket });
void startPairsWithRetry();

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info('shutting down, writing open hours', { signal });
  clearInterval(loop); clearTimeout(firstRetention); cancelRetention();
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
