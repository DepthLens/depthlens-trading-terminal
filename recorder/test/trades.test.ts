import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '../src/snapshot.js';
import { slotOf, TradeSlots, type AggTrade } from '../src/trades.js';

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0); // a 5s boundary
const trade = (a: number, ms: number, p: number, q: number, sell: boolean, n = 1): AggTrade => ({ a, T: T0 + ms, p, q, sell, n });

describe('trade aggregation per level and second', () => {
  it('sums buy and sell volume and counts per price within each second', () => {
    const s = new TradeSlots();
    s.add(trade(1, 100, 100, 1, false, 3));
    s.add(trade(2, 400, 100, 2, true));
    s.add(trade(3, 900, 101, 0.5, false));
    s.add(trade(4, 1200, 100, 4, false, 2)); // second 1, same price -> separate entry
    s.add(trade(5, 4999, 99, 1, true));      // second 4
    const out = s.take(T0)!;
    expect(out.trade_levels).toEqual([
      [100, 1, 2, 4, 0],
      [101, 0.5, 0, 1, 0],
      [100, 4, 0, 2, 1],
      [99, 0, 1, 1, 4],
    ]);
    expect(out.high).toBe(101);
    expect(out.low).toBe(99);
    expect(out.close).toBe(99);
    expect(out.price_points).toEqual([[0, 101], [1, 100], [4, 99]]);
    expect(s.take(T0)).toBeNull();
  });

  it('assigns slots and closing prices by exchange time and trade id, even out of order', () => {
    const s = new TradeSlots();
    s.add(trade(11, 6000, 105, 1, false)); // next slot
    s.add(trade(10, 2000, 104, 1, false));
    s.add(trade(9, 2500, 103, 1, true));    // older id arriving late: not the close
    expect(s.starts()).toEqual([T0, T0 + 5000]);
    const first = s.take(T0)!;
    expect(first.close).toBe(104);
    expect(first.price_points).toEqual([[2, 104]]);
    expect(slotOf(T0 + 5000 + 999)).toBe(T0 + 5000);
  });

  it('builds the snapshot in the shape the web app reads', () => {
    const s = new TradeSlots();
    s.add(trade(1, 0, 100, 1, false));
    const grid = { mid: 100.05, step: 0.01, base: 99.3, bids: new Array(150).fill(0), asks: new Array(150).fill(0) };
    const snap = buildSnapshot(T0, grid, s.take(T0))!;
    expect(Object.keys(snap).sort()).toEqual(['asks', 'base', 'bids', 'close', 'high', 'low', 'mid', 'price_points', 'source', 'step', 'trade_levels', 'ts']);
    expect(snap.ts).toBe('2026-12-05T12:00:00.000Z');
    expect(snap.source).toBe('binance');
    expect(snap.mid).toBe(100.05);
    // A slot with trades but no book is written like the database's price-only rows.
    const s2 = new TradeSlots(); s2.add(trade(2, 5000, 101, 1, true));
    const priceOnly = buildSnapshot(T0 + 5000, null, s2.take(T0 + 5000))!;
    expect(priceOnly).toMatchObject({ mid: 101, step: 1, base: 101, bids: [], asks: [], close: 101 });
    // A book with no trades has null high/low/close.
    expect(buildSnapshot(T0, grid, null)).toMatchObject({ trade_levels: [], high: null, low: null, close: null, price_points: [] });
    expect(buildSnapshot(T0, null, null)).toBeNull();
  });
});
