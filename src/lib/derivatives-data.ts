// Browser-safe Funding Rate and Open Interest rules: REST URLs, parsing and the maths shown in the panels.
export const FAPI = 'https://fapi.binance.com';
export const OI_PERIODS = ['5m', '15m', '1h', '4h', '1d'] as const;
export type OiPeriod = typeof OI_PERIODS[number];
const PERIOD_MS: Record<OiPeriod, number> = { '5m': 300_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };

export type FundingNow = { mark: number; index: number; rate: number; nextTime: number; time: number };
export type FundingPoint = { time: number; rate: number };
export type OiPoint = { time: number; contracts: number; usd: number };

export const premiumIndexUrl = (s: string) => `${FAPI}/fapi/v1/premiumIndex?symbol=${s}`;
export const fundingHistoryUrl = (s: string, limit = 8) => `${FAPI}/fapi/v1/fundingRate?symbol=${s}&limit=${limit}`;
export const openInterestUrl = (s: string) => `${FAPI}/fapi/v1/openInterest?symbol=${s}`;
/** Enough points for the 24h change at any period (1d needs 2). */
export function oiHistoryLimit(p: OiPeriod) { return Math.min(500, Math.max(30, Math.ceil(86_400_000 / PERIOD_MS[p]) + 1)); }
export const oiHistoryUrl = (s: string, p: OiPeriod) => `${FAPI}/futures/data/openInterestHist?symbol=${s}&period=${p}&limit=${oiHistoryLimit(p)}`;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
export function parsePremium(d: any): FundingNow | null {
  const r = { mark: num(d?.markPrice), index: num(d?.indexPrice), rate: num(d?.lastFundingRate), nextTime: num(d?.nextFundingTime), time: num(d?.time) };
  return Object.values(r).every(Number.isFinite) ? r : null;
}
export function parseFundingHistory(d: any): FundingPoint[] {
  return (Array.isArray(d) ? d : []).map(x => ({ time: num(x?.fundingTime), rate: num(x?.fundingRate) }))
    .filter(x => Number.isFinite(x.time) && Number.isFinite(x.rate)).sort((a, b) => b.time - a.time);
}
export function parseOiHistory(d: any): OiPoint[] {
  return (Array.isArray(d) ? d : []).map(x => ({ time: num(x?.timestamp), contracts: num(x?.sumOpenInterest), usd: num(x?.sumOpenInterestValue) }))
    .filter(x => Number.isFinite(x.time) && Number.isFinite(x.contracts) && Number.isFinite(x.usd)).sort((a, b) => a.time - b.time);
}
/** Funding rate as a signed percentage, e.g. 0.0001 → "+0.0100%". */
export function formatRate(rate: number) { const p = rate * 100; return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(4)}%`; }
/** Who pays: positive funding means longs pay shorts. */
export function payer(rate: number) { return rate > 0 ? 'Longs pay shorts' : rate < 0 ? 'Shorts pay longs' : 'No payment'; }
export function premium(mark: number, index: number) { const diff = mark - index; return { diff, pct: index ? (diff / index) * 100 : 0 }; }
export function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
/** % change from the history point closest to (latest time − span) to `current`; null when history is too short. */
export function oiChange(history: OiPoint[], current: number, now: number, spanMs: number): number | null {
  const target = now - spanMs;
  if (!history.length || !current || history[0]!.time > target + spanMs * 0.25) return null;
  let best = history[0]!;
  for (const h of history) if (Math.abs(h.time - target) < Math.abs(best.time - target)) best = h;
  return best.contracts ? ((current - best.contracts) / best.contracts) * 100 : null;
}
export function compactUsd(v: number) {
  const a = Math.abs(v);
  return a >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`;
}
export function compactNum(v: number) {
  const a = Math.abs(v);
  return a >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : v.toFixed(a < 10 ? 3 : 1);
}
