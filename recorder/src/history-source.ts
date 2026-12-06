import { decodeHour, HOUR_MS, hourOf, mergeSnapshots, objectKey, trimPrefix } from './archive.js';
import { errText, log } from './log.js';
import type { RecordedSnapshot } from './snapshot.js';
import type { ObjectStore } from './storage.js';

// Where read requests get snapshots: stored hours from R2 (through a small in-memory cache) merged with whatever
// the recorder still holds in memory for that hour (the hour in progress, and closed hours waiting to upload).
// Memory is read before storage, so an upload finishing mid-request can never open a gap.
export interface MemoryView {
  /** Snapshots still buffered for this pair and hour (the open hour, or one not yet handed to the uploader). */
  buffered(symbol: string, hour: number): RecordedSnapshot[];
  /** Snapshots of this hour waiting in the upload queue. */
  pending(symbol: string, hour: number): RecordedSnapshot[];
}

export class StorageReadError extends Error {}

type Entry = { snaps: RecordedSnapshot[] | null; weight: number; at: number; settled: boolean };
export type SourceOptions = { cacheBytes?: number; now?: () => number; slowMs?: number; openTtlMs?: number; settleMs?: number };

/** Rough in-memory size of a decoded snapshot (numbers in arrays plus object overhead). */
const weightOf = (snaps: readonly RecordedSnapshot[]): number => {
  let w = 256;
  for (const s of snaps) w += 400 + (s.bids.length + s.asks.length) * 9 + (s.trade_levels?.length ?? 0) * 90 + (s.price_points?.length ?? 0) * 50;
  return w;
};

export class HistorySource {
  private cache = new Map<string, Entry>();
  private inflight = new Map<string, Promise<RecordedSnapshot[] | null>>();
  private bytes = 0;
  private readonly cacheBytes: number;
  private readonly now: () => number;
  private readonly slowMs: number;
  private readonly openTtlMs: number;
  private readonly settleMs: number;
  storageReads = 0;
  storageErrors = 0;
  cacheHits = 0;

  constructor(private readonly store: ObjectStore, private readonly prefix: string, private readonly memory: MemoryView, o: SourceOptions = {}) {
    this.cacheBytes = o.cacheBytes ?? 160e6;
    this.now = o.now ?? Date.now;
    this.slowMs = o.slowMs ?? 1500;
    this.openTtlMs = o.openTtlMs ?? 60_000;
    // A stored hour is final once it has been closed this long (upload grace + retries); until then re-read it briefly.
    this.settleMs = o.settleMs ?? 10 * 60_000;
  }

  /** Drop a cached hour (called when the uploader rewrites it). */
  invalidate(key: string): void {
    const e = this.cache.get(key);
    if (e) { this.bytes -= e.weight; this.cache.delete(key); }
  }

  status() { return { cachedHours: this.cache.size, cacheMB: Math.round(this.bytes / 1e6), storageReads: this.storageReads, storageErrors: this.storageErrors, cacheHits: this.cacheHits }; }

  private ranges = new Map<string, { at: number; value: { first: string | null; last: string | null } }>();
  async range(symbol: string): Promise<{ first: string | null; last: string | null }> {
    const hit = this.ranges.get(symbol);
    if (hit && this.now() - hit.at < 300000) return hit.value;
    const prefix = `${trimPrefix(this.prefix)}/${symbol}/`;
    const hours = new Set<number>();
    try {
      for await (const key of this.store.list(prefix)) {
        if (!key.startsWith(prefix)) continue;
        const m = /^(\d{4}-\d{2}-\d{2})\/(\d{2})\.json\.gz$/.exec(key.slice(prefix.length));
        if (!m) continue;
        const t = Date.parse(`${m[1]}T${m[2]}:00:00Z`);
        if (Number.isFinite(t)) hours.add(t);
      }
    } catch { throw new StorageReadError('history listing unavailable'); }
    // Pending uploads and the forming hour remain readable before they exist in storage.
    const current = hourOf(this.now());
    for (let h = current - 10 * 86400000; h <= current; h += HOUR_MS) {
      if (this.memory.buffered(symbol, h).length || this.memory.pending(symbol, h).length) hours.add(h);
    }
    const ordered = [...hours].sort((a,b) => a-b);
    let first: string | null = null, last: string | null = null;
    for (const h of ordered) { const rows = await this.hour(symbol, h); if (rows.length) { first = rows[0]?.ts ?? null; break; } }
    for (const h of ordered.reverse()) { const rows = await this.hour(symbol, h); if (rows.length) { last = rows.at(-1)?.ts ?? null; break; } }
    const value = { first, last };
    this.ranges.set(symbol, { at: this.now(), value });
    return value;
  }

  /** Every snapshot of one pair for one UTC hour, stored and in-memory merged, sorted, no duplicate times. */
  async hour(symbol: string, hour: number): Promise<RecordedSnapshot[]> {
    const mem = mergeSnapshots(this.memory.pending(symbol, hour), this.memory.buffered(symbol, hour));
    const stored = await this.stored(symbol, hour);
    if (!stored || !stored.length) return mem;
    return mem.length ? mergeSnapshots(stored, mem) : stored;
  }

  /** Hour by hour, oldest first, for [from, to). Yields to the event loop between hours so recording never waits. */
  async *hours(symbol: string, from: number, to: number): AsyncGenerator<RecordedSnapshot[]> {
    for (let h = hourOf(from); h < to; h += HOUR_MS) {
      yield await this.hour(symbol, h);
      await new Promise<void>(r => setImmediate(r));
    }
  }

  private async stored(symbol: string, hour: number): Promise<RecordedSnapshot[] | null> {
    const now = this.now();
    if (hour > hourOf(now)) return null;
    const key = objectKey(this.prefix, symbol, hour);
    const hit = this.cache.get(key);
    if (hit && (hit.settled || now - hit.at < this.openTtlMs)) {
      this.cache.delete(key); this.cache.set(key, hit); // LRU order
      this.cacheHits++;
      return hit.snaps;
    }
    const running = this.inflight.get(key);
    if (running) return running;
    const job = this.read(key, hour).finally(() => this.inflight.delete(key));
    this.inflight.set(key, job);
    return job;
  }

  private async read(key: string, hour: number): Promise<RecordedSnapshot[] | null> {
    const t0 = this.now();
    let buf: Buffer | null;
    this.storageReads++;
    try { buf = await this.store.get(key); }
    catch (e) {
      this.storageErrors++;
      log.error('history: storage read failed', { key, ms: this.now() - t0, error: errText(e) });
      throw new StorageReadError(`storage read failed for ${key}`);
    }
    const ms = this.now() - t0;
    if (ms >= this.slowMs) log.warn('history: slow storage read', { key, ms, bytes: buf?.length ?? 0 });
    let snaps: RecordedSnapshot[] | null = null;
    if (buf) {
      try { snaps = await decodeHour(buf); }
      catch (e) {
        this.storageErrors++;
        log.error('history: stored hour unreadable', { key, error: errText(e) });
        throw new StorageReadError(`stored hour unreadable: ${key}`);
      }
    }
    const now = this.now();
    const entry: Entry = { snaps, weight: snaps ? weightOf(snaps) : 64, at: now, settled: snaps !== null && hour + HOUR_MS + this.settleMs <= now };
    this.invalidate(key);
    this.cache.set(key, entry); this.bytes += entry.weight;
    while (this.bytes > this.cacheBytes && this.cache.size > 1) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined || oldest === key) break;
      this.invalidate(oldest);
    }
    return snaps;
  }
}
