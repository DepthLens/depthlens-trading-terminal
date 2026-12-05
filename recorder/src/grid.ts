// 150-row resting-liquidity grid, identical to the web app's recorded format (public.ob_store in SQL):
// step is a "nice" 1/2/5 x 10^n close to 0.015% of mid, base sits 75 rows below the mid row,
// each row holds the USDT notional (price x quantity) of the resting orders in [base + i*step, base + (i+1)*step).
export const GRID_ROWS = 150;
const HALF_ROWS = 75;

export type Grid = { mid: number; step: number; base: number; bids: number[]; asks: number[] };
export type Level = readonly [price: number, qty: number];

/** Strip float noise such as 0.30000000000000004 without changing real precision. */
export const clean = (x: number): number => Number(x.toPrecision(12));
const cents = (v: number): number => Math.round(v * 100) / 100;

export function gridStep(mid: number): number {
  const raw = mid * 0.00015;
  const pw = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pw;
  return clean((m >= 5 ? 5 : m >= 2 ? 2 : 1) * pw);
}

export function gridBase(mid: number, step: number): number {
  return clean(Math.floor(mid / step) * step - HALF_ROWS * step);
}

/** Row index of a price, or -1 when it falls outside the grid. */
export function rowOf(price: number, base: number, step: number): number {
  const i = Math.floor((price - base) / step + 1e-9);
  return i >= 0 && i < GRID_ROWS ? i : -1;
}

export function buildGrid(bids: Iterable<Level>, asks: Iterable<Level>, bestBid: number, bestAsk: number): Grid | null {
  if (!(bestBid > 0) || !(bestAsk > 0) || bestBid >= bestAsk) return null;
  const mid = clean((bestBid + bestAsk) / 2);
  const step = gridStep(mid);
  const base = gridBase(mid, step);
  const fill = (levels: Iterable<Level>): number[] => {
    const rows = new Array<number>(GRID_ROWS).fill(0);
    for (const [price, qty] of levels) {
      if (!(qty > 0) || !(price > 0)) continue;
      const i = rowOf(price, base, step);
      if (i >= 0) rows[i] = (rows[i] ?? 0) + price * qty;
    }
    return rows.map(cents);
  };
  return { mid, step, base, bids: fill(bids), asks: fill(asks) };
}
