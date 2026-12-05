import type { Grid } from './grid.js';
import type { SlotTrades, TradeLevel } from './trades.js';

// Same fields the web app's RecordedSnapshot type (src/lib/heatmap-recorded.ts) parses.
export type RecordedSnapshot = {
  ts: string; source: string; mid: number; step: number; base: number; bids: number[]; asks: number[];
  trade_levels: TradeLevel[]; high: number | null; low: number | null; close: number | null; price_points: [number, number][];
};

/** One 5-second snapshot: the book grid captured at slot start plus the slot's trades. Trades-only slots mirror the
 *  database's trade rows (empty book arrays, step 1, base = mid = last price) so the app shows them as price-only. */
export function buildSnapshot(slotStart: number, grid: Grid | null, trades: SlotTrades | null, source = 'binance'): RecordedSnapshot | null {
  if (!grid && !trades) return null;
  const mid = grid ? grid.mid : (trades as SlotTrades).close;
  return {
    ts: new Date(slotStart).toISOString(),
    source,
    mid,
    step: grid ? grid.step : 1,
    base: grid ? grid.base : mid,
    bids: grid ? grid.bids : [],
    asks: grid ? grid.asks : [],
    trade_levels: trades ? trades.trade_levels : [],
    high: trades ? trades.high : null,
    low: trades ? trades.low : null,
    close: trades ? trades.close : null,
    price_points: trades ? trades.price_points : [],
  };
}
