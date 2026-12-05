export type Bar = { time: number; open: number; high: number; low: number; close: number };
export const NATIVE: Record<number, string> = { 1: '1m', 5: '5m', 15: '15m', 30: '30m', 60: '1h', 240: '4h', 1440: '1d' };
export function aggregate(bars: Bar[], minutes: number): Bar[] {
  const ms = minutes * 60000;
  const out: Bar[] = [];
  for (const b of bars) {
    const time = Math.floor(b.time / ms) * ms;
    const last = out.at(-1);
    if (last && last.time === time) { last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low); last.close = b.close; }
    else out.push({ ...b, time });
  }
  return out;
}
export function applyTrade(bar: Bar | undefined, time: number, price: number, minutes: number): Bar {
  const bucket = Math.floor(time / (minutes * 60000)) * minutes * 60000;
  if (!bar || bucket > bar.time) return { time: bucket, open: price, high: price, low: price, close: price };
  if (bucket < bar.time) return bar;
  return { ...bar, high: Math.max(bar.high, price), low: Math.min(bar.low, price), close: price };
}
// A delayed trade must not let the kline feed replace the displayed live price.
export function applyLivePrice(bar: Bar, time: number, price: number, minutes: number): Bar {
  return applyTrade(bar, Math.max(bar.time, time), price, minutes);
}

// Scroll-back history: older pages come from Binance klines with endTime, never from sockets.
const MINUTE_MS = 60000;
const NATIVE_DESC = [1440, 240, 60, 30, 15, 5, 1];
/** Largest native interval that divides the timeframe, so custom timeframes page back in coarse, aligned bars. */
export function historyBase(minutes: number): number {
  return NATIVE[minutes] ? minutes : NATIVE_DESC.find(n => minutes % n === 0) ?? 1;
}
export type HistoryRequest = { interval: string; endTime: number; limit: number; aligning: boolean; startTime?: number };
/** Next older page before the oldest loaded raw bar; an unaligned edge is first filled with 1m bars up to the base boundary. */
export function olderHistoryRequest(oldest: number, minutes: number, maxLimit = 1500): HistoryRequest {
  const base = historyBase(minutes), baseMs = base * MINUTE_MS;
  if (oldest % baseMs !== 0) return { interval: '1m', startTime: Math.floor(oldest / baseMs) * baseMs, endTime: oldest - 1, limit: Math.min(1500, maxLimit), aligning: true };
  return { interval: NATIVE[base] ?? '1m', endTime: oldest - 1, limit: Math.min(NATIVE[minutes] ? 1000 : 1500, maxLimit), aligning: false };
}
export function historyRequestUrl(symbol: string, req: HistoryRequest): string {
  const start = req.startTime === undefined ? '' : `&startTime=${req.startTime}`;
  return `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=${req.interval}&limit=${req.limit}${start}&endTime=${req.endTime}`;
}
const BYBIT_INTERVAL: Record<string, string> = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D' };
/** Same request on Bybit linear klines (max 1000 per page; build the request with maxLimit 1000). */
export function bybitHistoryRequestUrl(symbol: string, req: HistoryRequest): string {
  const start = req.startTime === undefined ? '' : `&start=${req.startTime}`;
  return `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${BYBIT_INTERVAL[req.interval] ?? '1'}&limit=${req.limit}${start}&end=${req.endTime}`;
}
/** The exchange has nothing older: an aligning fill found no bars, or a page came back short. */
export function reachedHistoryStart(req: HistoryRequest, received: number): boolean {
  return req.aligning ? received === 0 : received < req.limit;
}
/** Older bars strictly before the current first bar, sorted and de-duplicated, then the current bars unchanged. */
export function mergeOlderBars(older: Bar[], current: Bar[]): Bar[] {
  const first = current[0]?.time ?? Infinity;
  const kept = older.filter(b => b.time < first).sort((a, b) => a.time - b.time);
  const out: Bar[] = [];
  for (const b of kept) if (out.at(-1)?.time !== b.time) out.push(b);
  return out.concat(current);
}
/** Replace the bar with the same time or insert it in order (binary search). */
export function upsertBar(bars: Bar[], bar: Bar): void {
  const last = bars.at(-1);
  if (!last || bar.time > last.time) { bars.push(bar); return; }
  let lo = 0, hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, t = bars[mid]?.time ?? 0;
    if (t === bar.time) { bars[mid] = bar; return; }
    if (t < bar.time) lo = mid + 1; else hi = mid - 1;
  }
  bars.splice(lo, 0, bar);
}
