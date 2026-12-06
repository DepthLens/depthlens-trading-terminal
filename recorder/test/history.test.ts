import { describe, expect, it } from 'vitest';
import { baseTicks, cvdOf, footprintOf, profileOf, SnapshotThinner } from '../src/history.js';
import type { RecordedSnapshot } from '../src/snapshot.js';

const T0 = Date.UTC(2026, 11, 5, 13, 0, 0);
const NOW_FAR = T0 + 86_400_000; // every range in the past → closed
const snap = (ms: number, levels: [number, number, number, number, number][] = []): RecordedSnapshot => ({
  ts: new Date(ms).toISOString(), source: 'binance', mid: 100, step: 1, base: 25, bids: [1], asks: [2],
  trade_levels: levels, high: null, low: null, close: null, price_points: [],
});

describe('trade-based history (same rules as the database readers)', () => {
  const rows = [
    snap(T0 - 5000, [[100, 1, 0, 1, 4]]),            // trade at T0-1s → before the range
    snap(T0, [[100, 2, 1, 3, 0], [101, 0, 4, 1, 3]]), // T0, T0+3s
    snap(T0 + 55_000, [[102, 1, 1, 2, 4]]),           // T0+59s
    snap(T0 + 60_000, [[103, 5, 0, 1, 2]]),           // T0+62s (next minute)
  ];

  it('closed range: every trade in [from, to), cutoff is the range end', () => {
    const r = cvdOf(rows, T0, T0 + 120_000, NOW_FAR);
    expect(r.first).toBe(new Date(T0).toISOString());
    expect(r.cutoff).toBe(new Date(T0 + 120_000).toISOString());
    expect(r.minutes).toEqual([[T0, 3, 6, 302, 606], [T0 + 60_000, 5, 0, 515, 0]]);
  });

  it('open range: drops the newest second and reports it as cutoff', () => {
    const now = T0 + 70_000;
    const r = cvdOf(rows, T0, now, now);
    expect(r.cutoff).toBe(new Date(T0 + 62_000).toISOString());
    expect(r.minutes).toEqual([[T0, 3, 6, 302, 606]]);
  });

  it('open range with no trades has no cutoff; closed range with no trades ends at to', () => {
    expect(cvdOf([], T0, T0 + 1000, T0 + 2000).cutoff).toBeNull();
    expect(cvdOf([], T0, T0 + 1000, NOW_FAR).cutoff).toBe(new Date(T0 + 1000).toISOString());
  });

  it('a snapshot up to 5 s before from contributes its trades that fall inside', () => {
    const r = cvdOf([snap(T0 - 5000, [[100, 1, 0, 1, 4]]), snap(T0 - 5000, [[100, 7, 0, 1, 1]])], T0 - 1000, T0 + 1000, NOW_FAR);
    expect(r.minutes).toEqual([[T0 - 60_000, 1, 0, 100, 0]]);
  });

  it('footprint bins with floor(price / bin) per minute, sorted', () => {
    const r = footprintOf(rows, T0, T0 + 120_000, 2, NOW_FAR);
    expect(r.minutes).toEqual([[T0, [[50, 2, 5], [51, 1, 1]]], [T0 + 60_000, [[51, 5, 0]]]]);
  });

  it('profile rounds price to the nearest bin and returns bin prices', () => {
    const r = profileOf(rows, T0, T0 + 120_000, 2, NOW_FAR);
    expect(r.levels).toEqual([[100, 2, 1], [102, 1, 5], [104, 5, 0]]);
  });

  it('footprint server bin per timeframe matches the app', () => {
    expect([1, 5, 15, 30, 60, 240, 1440].map(baseTicks)).toEqual([5, 10, 20, 25, 50, 100, 250]);
  });
});

describe('heatmap thinning (ob_history)', () => {
  const rows = Array.from({ length: 24 }, (_, i) => snap(T0 + i * 5000));
  it('keeps the earliest snapshot per bucket inside [from, to)', () => {
    const t = new SnapshotThinner(T0 + 5000, T0 + 60_000, 15, 0, 100);
    for (const s of rows) t.feed(s);
    expect(t.rows.map(s => (Date.parse(s.ts) - T0) / 1000)).toEqual([5, 15, 30, 45]);
    expect(t.coveredUntil(NOW_FAR)).toBe(new Date(T0 + 60_000).toISOString());
  });
  it('pages with offset and limit and reports where the page ends', () => {
    const t = new SnapshotThinner(T0, T0 + 120_000, 5, 2, 3);
    for (const s of rows) if (!t.feed(s)) break;
    expect(t.rows.map(s => (Date.parse(s.ts) - T0) / 1000)).toEqual([10, 15, 20]);
    expect(t.hasMore).toBe(true);
    expect(t.coveredUntil(NOW_FAR)).toBe(new Date(T0 + 25_000).toISOString());
  });
});
