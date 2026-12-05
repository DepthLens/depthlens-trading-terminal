// Recorded set: a fixed list of pairs (overridable via RECORD_PAIRS). It never re-ranks or changes while running.
export const DEFAULT_PAIRS = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ZECUSDT', 'XRPUSDT', 'HYPEUSDT', 'DOGEUSDT', 'BNBUSDT', 'NEARUSDT', 'SUIUSDT',
  'MNTUSDT', 'ADAUSDT', 'STRKUSDT', 'ENAUSDT', '1000PEPEUSDT', 'LINKUSDT', 'UNIUSDT', 'WLDUSDT', 'XAUUSDT', 'XAGUSDT',
] as const;

export type ExchangeSymbol = { symbol: string; quoteAsset: string; status: string; contractType?: string; deliveryDate?: number | string };

const NO_EXPIRY = 4_000_000_000_000;
/** Same rule as the web app's pair list: USDT, trading, perpetual whatever its exact contract-type value. */
export function isListedPerpetual(s: ExchangeSymbol): boolean {
  if (s.quoteAsset !== 'USDT' || s.status !== 'TRADING') return false;
  const type = (s.contractType ?? '').toUpperCase();
  if (/QUARTER|MONTH|DELIVER/.test(type)) return false;
  const delivery = Number(s.deliveryDate);
  return type.includes('PERPETUAL') || !Number.isFinite(delivery) || delivery <= 0 || delivery >= NO_EXPIRY;
}

/** Comma/space-separated override → unique upper-case symbols in order; empty or absent → the defaults. */
export function parseConfiguredPairs(override?: string | null): string[] {
  const list = (override ?? '').split(/[\s,]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
  return list.length ? [...new Set(list)] : [...DEFAULT_PAIRS];
}

/** Splits the configured list into pairs Binance USD-M currently trades as perpetuals and those it does not. */
export function resolveActivePairs(desired: readonly string[], symbols: readonly ExchangeSymbol[]): { active: string[]; unavailable: string[] } {
  const listed = new Set(symbols.filter(isListedPerpetual).map(s => s.symbol));
  return { active: desired.filter(s => listed.has(s)), unavailable: desired.filter(s => !listed.has(s)) };
}
