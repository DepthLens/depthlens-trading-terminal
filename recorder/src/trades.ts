// Per-pair 5-second trade aggregation, identical to the web app's recorded format (public.ob_store_trades):
// trade_levels = [price, buy coin volume, sell coin volume, trade count, second 0..4 within the slot],
// price_points = [second, last price in that second], plus high / low / close of the slot.
// Slots and seconds come from the exchange trade time T, so late or backfilled trades land in the right place.
export const SLOT_MS = 5000;
export const slotOf = (ms: number): number => Math.floor(ms / SLOT_MS) * SLOT_MS;

export type AggTrade = { a: number; p: number; q: number; T: number; sell: boolean; n: number };
export type TradeLevel = [price: number, buy: number, sell: number, count: number, sec: number];
export type SlotTrades = { trade_levels: TradeLevel[]; high: number; low: number; close: number; price_points: [number, number][] };

type Slot = { levels: Map<string, TradeLevel>; points: Map<number, { a: number; p: number }>; high: number; low: number; lastA: number; close: number };

const tidy = (v: number): number => Number(v.toPrecision(12));

export class TradeSlots {
  private slots = new Map<number, Slot>();

  add(t: AggTrade): void {
    const start = slotOf(t.T);
    let s = this.slots.get(start);
    if (!s) { s = { levels: new Map(), points: new Map(), high: -Infinity, low: Infinity, lastA: -1, close: t.p }; this.slots.set(start, s); }
    const sec = Math.floor(t.T / 1000) % 5;
    const key = `${sec}|${t.p}`;
    const level = s.levels.get(key) ?? [t.p, 0, 0, 0, sec];
    if (t.sell) level[2] += t.q; else level[1] += t.q;
    level[3] += Math.max(1, t.n);
    s.levels.set(key, level);
    const point = s.points.get(sec);
    if (!point || t.a > point.a) s.points.set(sec, { a: t.a, p: t.p });
    if (t.p > s.high) s.high = t.p;
    if (t.p < s.low) s.low = t.p;
    if (t.a > s.lastA) { s.lastA = t.a; s.close = t.p; }
  }

  starts(): number[] { return [...this.slots.keys()].sort((a, b) => a - b); }

  /** Remove a slot and return its aggregate (null when the slot had no trades). */
  take(start: number): SlotTrades | null {
    const s = this.slots.get(start);
    if (!s) return null;
    this.slots.delete(start);
    const trade_levels = [...s.levels.values()]
      .map(([p, b, se, n, sec]): TradeLevel => [p, tidy(b), tidy(se), n, sec])
      .sort((x, y) => x[4] - y[4] || x[0] - y[0]);
    const price_points = [...s.points].sort((x, y) => x[0] - y[0]).map(([sec, v]): [number, number] => [sec, v.p]);
    return { trade_levels, high: s.high, low: s.low, close: s.close, price_points };
  }
}
