import { gunzip, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import type { RecordedSnapshot } from './snapshot.js';

// One object per pair per UTC hour: {prefix}/{SYMBOL}/{YYYY-MM-DD}/{HH}.json.gz, a gzipped JSON array of snapshots.
export const HOUR_MS = 3_600_000;
export const hourOf = (ms: number): number => Math.floor(ms / HOUR_MS) * HOUR_MS;
export const trimPrefix = (prefix: string): string => prefix.replace(/^\/+|\/+$/g, '');

export function objectKey(prefix: string, symbol: string, hourStart: number, suffix = ''): string {
  const iso = new Date(hourOf(hourStart)).toISOString();
  return `${trimPrefix(prefix)}/${symbol}/${iso.slice(0, 10)}/${iso.slice(11, 13)}${suffix}.json.gz`;
}

export type HourBatch = { symbol: string; hour: number; snapshots: RecordedSnapshot[] };

/** In-memory snapshots per pair per UTC hour until the hour closes. */
export class HourBuffers {
  private map = new Map<string, HourBatch>();

  add(symbol: string, snap: RecordedSnapshot): void {
    const hour = hourOf(Date.parse(snap.ts));
    const k = `${symbol}|${hour}`;
    let batch = this.map.get(k);
    if (!batch) { batch = { symbol, hour, snapshots: [] }; this.map.set(k, batch); }
    batch.snapshots.push(snap);
  }

  /** Copy of the snapshots held for one pair and hour (read API; does not change recording). */
  peek(symbol: string, hour: number): RecordedSnapshot[] { return this.map.get(`${symbol}|${hour}`)?.snapshots.slice() ?? []; }

  /** Remove and return every hour that ended at least graceMs ago. */
  takeClosed(now: number, graceMs: number): HourBatch[] {
    const out: HourBatch[] = [];
    for (const [k, b] of this.map) if (b.hour + HOUR_MS + graceMs <= now) { out.push(b); this.map.delete(k); }
    return out.sort((a, b) => a.hour - b.hour || a.symbol.localeCompare(b.symbol));
  }

  /** Remove and return everything, including the open hour (used on shutdown). */
  takeAll(): HourBatch[] { const out = [...this.map.values()]; this.map.clear(); return out; }

  stats(): { hours: number; snapshots: number } {
    let snapshots = 0; for (const b of this.map.values()) snapshots += b.snapshots.length;
    return { hours: this.map.size, snapshots };
  }
}

/** Merge two snapshot lists by timestamp; on a duplicate timestamp the second list wins. Sorted by time. */
export function mergeSnapshots(older: readonly RecordedSnapshot[], newer: readonly RecordedSnapshot[]): RecordedSnapshot[] {
  const byTs = new Map<string, RecordedSnapshot>();
  for (const s of older) byTs.set(s.ts, s);
  for (const s of newer) byTs.set(s.ts, s);
  return [...byTs.values()].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
export async function encodeHour(snaps: readonly RecordedSnapshot[]): Promise<Buffer> {
  return gzipAsync(Buffer.from(JSON.stringify(snaps)), { level: 9 });
}
export async function decodeHour(buf: Buffer): Promise<RecordedSnapshot[]> {
  const parsed: unknown = JSON.parse((await gunzipAsync(buf)).toString('utf8'));
  if (!Array.isArray(parsed)) throw new Error('Hour file is not a JSON array');
  return parsed as RecordedSnapshot[];
}
