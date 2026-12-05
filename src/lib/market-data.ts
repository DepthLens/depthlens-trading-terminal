export type PriceSpec = { precision: number; minMove: number };
export type Market = { symbol: string; pricePrecision: number; filters: { filterType: string; tickSize?: string }[] };
export type Quote = { price: number; change: number; quoteVolume: number };
export function priceSpec(market: Market): PriceSpec {
  const tick = market.filters.find(f => f.filterType === 'PRICE_FILTER')?.tickSize;
  const minMove = Number(tick);
  const decimals = tick?.replace(/0+$/, '').split('.')[1]?.length ?? 0;
  const precision = Math.max(market.pricePrecision, decimals);
  return { precision, minMove: Number.isFinite(minMove) && minMove > 0 ? minMove : 10 ** -precision };
}
export function formatPrice(price: number, spec: PriceSpec): string {
  return price.toLocaleString('en-US', { minimumFractionDigits: spec.precision, maximumFractionDigits: spec.precision });
}
/** Binance exchangeInfo symbol fields used to build the pair list. */
export type ExchangeSymbol = Market & { quoteAsset?: string; status?: string; contractType?: string; deliveryDate?: number; baseAsset?: string; underlyingType?: string };
// Binance gives perpetuals (crypto and TradFi alike) a placeholder delivery date in the year 2100.
const NO_EXPIRY = 4_000_000_000_000;
/** USDT-settled, currently trading and perpetual, whatever its category or exact contract-type value. */
export function isListedPerpetual(s: ExchangeSymbol): boolean {
  if (s.quoteAsset !== 'USDT' || s.status !== 'TRADING') return false;
  const type = (s.contractType ?? '').toUpperCase();
  if (/QUARTER|MONTH|DELIVER/.test(type)) return false;
  const delivery = Number(s.deliveryDate);
  return type.includes('PERPETUAL') || !Number.isFinite(delivery) || delivery <= 0 || delivery >= NO_EXPIRY;
}
const ASSET_NAMES: Record<string, string> = { XAU: 'Gold', XAUT: 'Tether Gold', PAXG: 'PAX Gold', XAG: 'Silver', XPT: 'Platinum', XPD: 'Palladium', COPPER: 'Copper', CL: 'WTI Crude Oil', BZ: 'Brent Crude Oil', NATGAS: 'Natural Gas', USDBRL: 'USD/BRL' };
const CATEGORY: Record<string, string> = { COMMODITY: 'Commodity', EQUITY: 'Stock', HK_EQUITY: 'HK stock', KR_EQUITY: 'KR stock', TW_EQUITY: 'TW stock', CN_EQUITY: 'CN stock', INDEX: 'Index', FX: 'FX', PREMARKET: 'Pre-market' };
/** Short name shown under the symbol and matched by search ('' for ordinary crypto pairs). */
export function marketLabel(s: ExchangeSymbol): string {
  return ASSET_NAMES[s.baseAsset ?? ''] ?? CATEGORY[s.underlyingType ?? ''] ?? '';
}
/** Search matches the symbol or its label, case-insensitively. */
export function matchesMarket(symbol: string, label: string | undefined, query: string): boolean {
  const q = query.trim().toUpperCase();
  return !q || symbol.includes(q) || Boolean(label && label.toUpperCase().includes(q));
}
const PINNED = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT'];
export function sortMarkets(pairs: string[], quotes: Record<string, Quote>): string[] {
  return [...pairs].sort((a, b) => {
    const ai = PINNED.indexOf(a), bi = PINNED.indexOf(b);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 3 : ai) - (bi < 0 ? 3 : bi);
    return (quotes[b]?.quoteVolume ?? 0) - (quotes[a]?.quoteVolume ?? 0) || a.localeCompare(b);
  });
}
/** Bybit v5 linear tickers → list quotes (price24hPcnt is a fraction, turnover24h is quote volume). */
export function bybitListQuotes(body: any): Record<string, Quote> | null {
  const list = body?.result?.list;
  if (body?.retCode !== 0 || !Array.isArray(list)) return null;
  const out: Record<string, Quote> = {};
  for (const t of list) {
    const price = Number(t.lastPrice), change = Number(t.price24hPcnt) * 100;
    if (typeof t.symbol === 'string' && price > 0 && Number.isFinite(change)) out[t.symbol] = { price, change, quoteVolume: Number(t.turnover24h) || 0 };
  }
  return out;
}
