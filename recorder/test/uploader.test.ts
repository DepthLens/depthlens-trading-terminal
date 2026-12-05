import { describe, expect, it } from 'vitest';
import { decodeHour, encodeHour } from '../src/archive.js';
import { buildSnapshot } from '../src/snapshot.js';
import type { ObjectStore } from '../src/storage.js';
import { UploadQueue } from '../src/uploader.js';

const H = Date.UTC(2026, 11, 5, 13);
const snap = (ms: number, close: number) => buildSnapshot(ms, null, { trade_levels: [], high: close, low: close, close, price_points: [] })!;

class FakeStore implements ObjectStore {
  files = new Map<string, Buffer>();
  failPuts = 0;
  async put(key: string, body: Buffer) { if (this.failPuts > 0) { this.failPuts--; throw new Error('network down'); } this.files.set(key, body); }
  async get(key: string) { return this.files.get(key) ?? null; }
  async *list() { yield* this.files.keys(); }
  async deleteMany(keys: string[]) { for (const k of keys) this.files.delete(k); }
}

describe('upload queue', () => {
  it('keeps a failed hour in memory and uploads it on retry', async () => {
    const store = new FakeStore(); store.failPuts = 2;
    let now = H + 3_700_000;
    const q = new UploadQueue(store, 'depthlens', () => now);
    q.enqueue({ symbol: 'BTCUSDT', hour: H, snapshots: [snap(H, 1)] });
    await q.kick();
    expect(q.pending).toBe(1);
    now += 10 * 60_000; await q.kick(); // second failure
    expect(q.pending).toBe(1);
    now += 10 * 60_000; await q.kick();
    expect(q.pending).toBe(0);
    expect((await decodeHour(store.files.get('depthlens/BTCUSDT/2026-12-05/13.json.gz')!)).map(s => s.close)).toEqual([1]);
  });

  it('merges with an hour already stored instead of overwriting it', async () => {
    const store = new FakeStore();
    store.files.set('depthlens/BTCUSDT/2026-12-05/13.json.gz', await encodeHour([snap(H, 1)]));
    const q = new UploadQueue(store, 'depthlens');
    q.enqueue({ symbol: 'BTCUSDT', hour: H, snapshots: [snap(H + 5000, 2)] });
    await q.kick();
    expect((await decodeHour(store.files.get('depthlens/BTCUSDT/2026-12-05/13.json.gz')!)).map(s => s.close)).toEqual([1, 2]);
  });
});
