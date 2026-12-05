import { describe, expect, it } from 'vitest';
import { decodeHour, encodeHour, HourBuffers, HOUR_MS, mergeSnapshots, objectKey } from '../src/archive.js';
import { buildSnapshot } from '../src/snapshot.js';

const H = Date.UTC(2026, 11, 5, 13, 0, 0);
const snap = (ms: number, close = 1) => buildSnapshot(ms, null, { trade_levels: [], high: close, low: close, close, price_points: [] })!;

describe('hourly file grouping', () => {
  it('names one object per pair per UTC hour', () => {
    expect(objectKey('depthlens', 'BTCUSDT', H + 59 * 60_000)).toBe('depthlens/BTCUSDT/2026-12-05/13.json.gz');
    expect(objectKey('/depthlens/', 'XAUUSDT', Date.UTC(2026, 0, 1, 0, 0, 5))).toBe('depthlens/XAUUSDT/2026-01-01/00.json.gz');
  });

  it('groups snapshots per pair and hour and releases an hour only after it closes', () => {
    const b = new HourBuffers();
    b.add('BTCUSDT', snap(H));
    b.add('BTCUSDT', snap(H + HOUR_MS - 5000));
    b.add('BTCUSDT', snap(H + HOUR_MS)); // next hour
    b.add('ETHUSDT', snap(H + 5000));
    expect(b.takeClosed(H + HOUR_MS + 10_000, 15_000)).toEqual([]);
    const closed = b.takeClosed(H + HOUR_MS + 15_000, 15_000);
    expect(closed.map(c => [c.symbol, c.hour, c.snapshots.length])).toEqual([['BTCUSDT', H, 2], ['ETHUSDT', H, 1]]);
    expect(b.stats()).toEqual({ hours: 1, snapshots: 1 });
    expect(b.takeAll().map(c => c.hour)).toEqual([H + HOUR_MS]);
  });

  it('round-trips through gzip and merges with a stored partial hour without losing either side', async () => {
    const stored = [snap(H, 1), snap(H + 5000, 2)];
    const fresh = [snap(H + 5000, 3), snap(H + 10_000, 4)];
    const merged = mergeSnapshots(await decodeHour(await encodeHour(stored)), fresh);
    expect(merged.map(s => s.close)).toEqual([1, 3, 4]);
  });
});
