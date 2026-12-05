import { describe, expect, it } from 'vitest';
import { aggregate, historyBase, mergeOlderBars, olderHistoryRequest, reachedHistoryStart, upsertBar, type Bar } from '@/lib/chart-data';
const bar = (time: number, p = 1): Bar => ({ time, open: p, high: p, low: p, close: p });
const M = 60000;
describe('chart scroll-back history', () => {
  it('pages native timeframes back from just before the oldest candle', () => {
    expect(olderHistoryRequest(1000 * 5 * M, 5)).toEqual({ interval: '5m', endTime: 1000 * 5 * M - 1, limit: 1000, aligning: false });
  });
  it('pages custom timeframes with the largest dividing native interval once aligned', () => {
    expect(historyBase(120)).toBe(60);
    expect(historyBase(45)).toBe(15);
    expect(historyBase(7)).toBe(1);
    expect(olderHistoryRequest(10 * 60 * M, 120)).toMatchObject({ interval: '1h', limit: 1500, aligning: false });
  });
  it('first fills an unaligned custom edge with 1m bars up to the base boundary', () => {
    const oldest = 10 * 60 * M + 17 * M;
    expect(olderHistoryRequest(oldest, 120)).toEqual({ interval: '1m', startTime: 10 * 60 * M, endTime: oldest - 1, limit: 1500, aligning: true });
  });
  it('stops at the start of history on a short page or an empty fill', () => {
    const page = olderHistoryRequest(1000 * M, 1);
    expect(reachedHistoryStart(page, 1000)).toBe(false);
    expect(reachedHistoryStart(page, 420)).toBe(true);
    expect(reachedHistoryStart(page, 0)).toBe(true);
    const fill = olderHistoryRequest(17 * M, 120);
    expect(reachedHistoryStart(fill, 17)).toBe(false);
    expect(reachedHistoryStart(fill, 0)).toBe(true);
  });
  it('prepends only strictly older bars, deduplicated and sorted', () => {
    const merged = mergeOlderBars([bar(3 * M), bar(1 * M), bar(1 * M), bar(5 * M)], [bar(4 * M), bar(5 * M)]);
    expect(merged.map(b => b.time / M)).toEqual([1, 3, 4, 5]);
  });
  it('mixed coarse and 1m raw bars aggregate into whole custom candles', () => {
    const raw = mergeOlderBars([bar(0, 10), bar(60 * M, 30)], [bar(120 * M, 5), bar(121 * M, 50)]);
    const out = aggregate(raw, 120);
    expect(out).toEqual([{ time: 0, open: 10, high: 30, low: 10, close: 30 }, { time: 120 * M, open: 5, high: 50, low: 5, close: 50 }]);
  });
  it('upserts bars in time order', () => {
    const bars = [bar(1), bar(3), bar(5)];
    upsertBar(bars, bar(3, 9)); upsertBar(bars, bar(4)); upsertBar(bars, bar(6)); upsertBar(bars, bar(0));
    expect(bars.map(b => b.time)).toEqual([0, 1, 3, 4, 5, 6]);
    expect(bars[2]?.close).toBe(9);
  });
});
