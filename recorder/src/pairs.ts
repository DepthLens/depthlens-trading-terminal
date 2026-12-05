// Recorded set: the 18 highest 24h quote-volume USDT perpetuals plus XAUUSDT and XAGUSDT, always 20 pairs.
export const PINNED = ['XAUUSDT', 'XAGUSDT'] as const;
export const TOP_COUNT = 18;

export type ExchangeSymbol = { symbol: string; quoteAsset: string; status: string; contractType?: string; deliveryDate?: number | string };
export type Ticker = { symbol: string; quoteVolume: string | number };

const NO_EXPIRY = 4_000_000_000_000;
/** Same rule as the web app's pair list: USDT, trading, perpetual whatever its exact contract-type value. */
export function isListedPerpetual(s: ExchangeSymbol): boolean {
  if (s.quoteAsset !== 'USDT' || s.status !== 'TRADING') return false;
  const type = (s.contractType ?? '').toUpperCase();
  if (/QUARTER|MONTH|DELIVER/.test(type)) return false;
  const delivery = Number(s.deliveryDate);
  return type.includes('PERPETUAL') || !Number.isFinite(delivery) || delivery <= 0 || delivery >= NO_EXPIRY;
}

export function selectPairs(symbols: readonly ExchangeSymbol[], tickers: readonly Ticker[], pinned: readonly string[] = PINNED, top = TOP_COUNT): string[] {
  const listed = new Set(symbols.filter(isListedPerpetual).map(s => s.symbol));
  const pinnedSet = new Set(pinned);
  const ranked = tickers
    .filter(t => listed.has(t.symbol) && !pinnedSet.has(t.symbol))
    .map(t => ({ symbol: t.symbol, vol: Number(t.quoteVolume) }))
    .filter(t => Number.isFinite(t.vol))
    .sort((a, b) => b.vol - a.vol || a.symbol.localeCompare(b.symbol))
    .slice(0, top)
    .map(t => t.symbol);
  return [...ranked, ...pinned.filter(s => listed.has(s))];
}

export function diffPairs(current: Iterable<string>, next: Iterable<string>): { added: string[]; removed: string[] } {
  const a = new Set(current), b = new Set(next);
  return { added: [...b].filter(s => !a.has(s)), removed: [...a].filter(s => !b.has(s)) };
}
