import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { DEFAULT_PAIRS, isListedPerpetual, parseConfiguredPairs, resolveActivePairs, type ExchangeSymbol } from '../src/pairs.js';

const perp = (symbol: string, extra: Partial<ExchangeSymbol> = {}): ExchangeSymbol => ({ symbol, quoteAsset: 'USDT', status: 'TRADING', contractType: 'PERPETUAL', ...extra });
const TWENTY = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ZECUSDT', 'XRPUSDT', 'HYPEUSDT', 'DOGEUSDT', 'BNBUSDT', 'NEARUSDT', 'SUIUSDT',
  'MNTUSDT', 'ADAUSDT', 'STRKUSDT', 'ENAUSDT', '1000PEPEUSDT', 'LINKUSDT', 'UNIUSDT', 'WLDUSDT', 'XAUUSDT', 'XAGUSDT'];
// An exchange where every default trades, plus high-profile stock/ETF perpetuals that must never be picked up.
const exchange: ExchangeSymbol[] = [
  ...TWENTY.map(s => perp(s, s === 'XAUUSDT' || s === 'XAGUSDT' ? { contractType: 'TRADIFI_PERPETUAL' } : {})),
  ...['SOXLUSDT', 'NVDAUSDT', 'SNDKUSDT', 'SKHYNIXUSDT'].map(s => perp(s, { contractType: 'TRADIFI_PERPETUAL' })),
];
const baseEnv = { R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd' };

describe('fixed pair set', () => {
  it('defaults to exactly the twenty named pairs, in order', () => {
    expect([...DEFAULT_PAIRS]).toEqual(TWENTY);
    expect(parseConfiguredPairs(undefined)).toEqual(TWENTY);
    expect(parseConfiguredPairs('')).toEqual(TWENTY);
    expect(parseConfiguredPairs(loadConfig(baseEnv).recordPairs)).toEqual(TWENTY);
  });

  it('records exactly the twenty when all trade, and never a stock or ETF perpetual', () => {
    const { active, unavailable } = resolveActivePairs(parseConfiguredPairs(), exchange);
    expect(active).toEqual(TWENTY);
    expect(unavailable).toEqual([]);
    for (const s of ['SOXLUSDT', 'NVDAUSDT', 'SNDKUSDT', 'SKHYNIXUSDT']) expect(active).not.toContain(s);
  });

  it('the RECORD_PAIRS override records only that shorter list', () => {
    const cfg = loadConfig({ ...baseEnv, RECORD_PAIRS: ' btcusdt, ETHUSDT ,SOLUSDT,ETHUSDT ' });
    const desired = parseConfiguredPairs(cfg.recordPairs);
    expect(desired).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
    expect(resolveActivePairs(desired, exchange).active).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
  });

  it('a symbol that is not trading is reported unavailable while the rest keep recording', () => {
    const withoutMnt = exchange.filter(s => s.symbol !== 'MNTUSDT').concat(perp('WLDUSDT', { status: 'SETTLING' }));
    const halted = withoutMnt.filter(s => s.symbol !== 'WLDUSDT').concat(perp('WLDUSDT', { status: 'BREAK' }));
    const { active, unavailable } = resolveActivePairs(parseConfiguredPairs(), halted);
    expect(unavailable).toEqual(['MNTUSDT', 'WLDUSDT']);
    expect(active).toEqual(TWENTY.filter(s => s !== 'MNTUSDT' && s !== 'WLDUSDT'));
  });

  it('uses the web app perpetual rule (no single contract-type value)', () => {
    expect(isListedPerpetual(perp('X', { contractType: 'TRADIFI_PERPETUAL' }))).toBe(true);
    expect(isListedPerpetual(perp('X', { contractType: 'NEXT_QUARTER' }))).toBe(false);
    expect(isListedPerpetual(perp('X', { status: 'BREAK' }))).toBe(false);
  });
});
