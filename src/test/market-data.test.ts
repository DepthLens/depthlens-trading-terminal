import { describe, expect, it } from 'vitest';
import { formatPrice, isListedPerpetual, marketLabel, matchesMarket, priceSpec, sortMarkets, type ExchangeSymbol } from '@/lib/market-data';
describe('Binance market rules', () => {
  it('keeps a 0.0000123 price nonzero with exchange precision and tick size', () => {
    const spec = priceSpec({ symbol: 'LOWUSDT', pricePrecision: 7, filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00000010' }] });
    expect(spec).toEqual({ precision: 7, minMove: 0.0000001 });
    expect(formatPrice(0.0000123, spec)).toBe('0.0000123');
  });
  it('pins BTC, ETH, BNB before descending 24h quote volume', () => {
    const quote = (quoteVolume: number) => ({ price: 1, change: 0, quoteVolume });
    expect(sortMarkets(['DOGEUSDT', 'BNBUSDT', 'LOWUSDT', 'ETHUSDT', 'BTCUSDT'], { DOGEUSDT: quote(10), LOWUSDT: quote(20) }))
      .toEqual(['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'LOWUSDT', 'DOGEUSDT']);
  });
  const sym = (o: Partial<ExchangeSymbol>): ExchangeSymbol => ({ symbol: 'X', pricePrecision: 2, filters: [], quoteAsset: 'USDT', status: 'TRADING', contractType: 'PERPETUAL', deliveryDate: 4133404800000, ...o });
  it('lists TradFi perpetuals like XAUUSDT next to crypto perpetuals', () => {
    expect(isListedPerpetual(sym({ symbol: 'BTCUSDT' }))).toBe(true);
    expect(isListedPerpetual(sym({ symbol: 'XAUUSDT', contractType: 'TRADIFI_PERPETUAL' }))).toBe(true);
    expect(isListedPerpetual(sym({ symbol: 'NEWUSDT', contractType: 'SOMETHING_NEW' }))).toBe(true);
  });
  it('excludes dated futures, non-trading and non-USDT contracts', () => {
    expect(isListedPerpetual(sym({ symbol: 'BTCUSDT_261225', contractType: 'CURRENT_QUARTER', deliveryDate: 1798185600000 }))).toBe(false);
    expect(isListedPerpetual(sym({ contractType: 'NEXT_QUARTER', deliveryDate: 1806048000000 }))).toBe(false);
    expect(isListedPerpetual(sym({ status: 'SETTLING' }))).toBe(false);
    expect(isListedPerpetual(sym({ quoteAsset: 'USDC' }))).toBe(false);
  });
  it('labels Gold apart from Tether Gold and finds both by name', () => {
    expect(marketLabel(sym({ baseAsset: 'XAU', underlyingType: 'COMMODITY' }))).toBe('Gold');
    expect(marketLabel(sym({ baseAsset: 'XAUT', underlyingType: 'COIN' }))).toBe('Tether Gold');
    expect(marketLabel(sym({ baseAsset: 'DOGE', underlyingType: 'COIN' }))).toBe('');
    expect(matchesMarket('XAGUSDT', 'Silver', 'xag')).toBe(true);
    expect(matchesMarket('XAUUSDT', 'Gold', 'gold')).toBe(true);
    expect(matchesMarket('BTCUSDT', undefined, 'gold')).toBe(false);
  });
});
