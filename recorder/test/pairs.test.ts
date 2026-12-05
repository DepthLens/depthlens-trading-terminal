import { describe, expect, it } from 'vitest';
import { diffPairs, isListedPerpetual, selectPairs, type ExchangeSymbol, type Ticker } from '../src/pairs.js';

const perp = (symbol: string, extra: Partial<ExchangeSymbol> = {}): ExchangeSymbol => ({ symbol, quoteAsset: 'USDT', status: 'TRADING', contractType: 'PERPETUAL', ...extra });
const crypto = Array.from({ length: 25 }, (_, i) => `C${String(i).padStart(2, '0')}USDT`);
const symbols: ExchangeSymbol[] = [
  ...crypto.map(s => perp(s)),
  perp('XAUUSDT', { contractType: 'TRADIFI_PERPETUAL' }),
  perp('XAGUSDT', { contractType: 'TRADIFI_PERPETUAL' }),
  perp('BTCUSDT_261225', { contractType: 'CURRENT_QUARTER', deliveryDate: 1798185600000 }),
  perp('DEADUSDT', { status: 'SETTLING' }),
  perp('BTCUSDC', { quoteAsset: 'USDC' }),
];
// Volume descends with the index; dated, halted and USDC contracts have the biggest volume but must be skipped.
const tickers: Ticker[] = [
  ...crypto.map((s, i) => ({ symbol: s, quoteVolume: String(1e9 - i * 1e6) })),
  { symbol: 'XAUUSDT', quoteVolume: '5' }, { symbol: 'XAGUSDT', quoteVolume: '4' },
  { symbol: 'BTCUSDT_261225', quoteVolume: '9e12' }, { symbol: 'DEADUSDT', quoteVolume: '9e12' }, { symbol: 'BTCUSDC', quoteVolume: '9e12' },
];

describe('pair selection', () => {
  it('records the 18 highest quote-volume USDT perpetuals plus XAUUSDT and XAGUSDT', () => {
    const pairs = selectPairs(symbols, tickers);
    expect(pairs).toHaveLength(20);
    expect(pairs.slice(0, 18)).toEqual(crypto.slice(0, 18));
    expect(pairs.slice(18)).toEqual(['XAUUSDT', 'XAGUSDT']);
  });

  it('still totals twenty when a pinned pair is already in the top volume', () => {
    const hot = tickers.map(t => (t.symbol === 'XAUUSDT' ? { ...t, quoteVolume: '9e9' } : t));
    const pairs = selectPairs(symbols, hot);
    expect(pairs).toHaveLength(20);
    expect(pairs.filter(p => p === 'XAUUSDT')).toHaveLength(1);
    expect(pairs).toContain(crypto[17]); // the 18th crypto pair keeps its place
  });

  it('uses the web app perpetual rule (no single contract-type value)', () => {
    expect(isListedPerpetual(perp('X', { contractType: 'TRADIFI_PERPETUAL' }))).toBe(true);
    expect(isListedPerpetual(perp('X', { contractType: 'NEXT_QUARTER' }))).toBe(false);
    expect(isListedPerpetual(perp('X', { status: 'BREAK' }))).toBe(false);
  });

  it('reports which pairs enter and leave the set', () => {
    expect(diffPairs(['A', 'B', 'C'], ['B', 'C', 'D'])).toEqual({ added: ['D'], removed: ['A'] });
  });
});
