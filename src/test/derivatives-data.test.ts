import { describe, it, expect } from 'vitest';
import { formatRate, payer, premium, countdown, oiChange, parsePremium, parseOiHistory, oiHistoryLimit } from '@/lib/derivatives-data';
describe('derivatives data', () => {
  it('shows funding as a signed percentage', () => { expect(formatRate(0.000058)).toBe('+0.0058%'); expect(formatRate(-0.00002)).toBe('−0.0020%'); });
  it('positive funding means longs pay shorts', () => { expect(payer(0.0001)).toBe('Longs pay shorts'); expect(payer(-0.0001)).toBe('Shorts pay longs'); });
  it('premium is mark minus index', () => { const p = premium(101, 100); expect(p.diff).toBe(1); expect(p.pct).toBeCloseTo(1); });
  it('countdown to settlement', () => { expect(countdown(2 * 3600_000 + 45 * 60_000 + 18_000)).toBe('02:45:18'); expect(countdown(-5)).toBe('00:00:00'); });
  it('open interest change vs the point one span ago', () => {
    const h = [{ time: 0, contracts: 100, usd: 1 }, { time: 3600_000, contracts: 110, usd: 1 }];
    expect(oiChange(h, 120, 3600_000, 3600_000)).toBeCloseTo(20);
    expect(oiChange(h, 120, 3600_000, 86_400_000)).toBeNull();
  });
  it('parses exchange payloads', () => {
    expect(parsePremium({ markPrice: '1', indexPrice: '1', lastFundingRate: '0.0001', nextFundingTime: 5, time: 1 })?.rate).toBe(0.0001);
    expect(parsePremium({})).toBeNull();
    expect(parseOiHistory([{ timestamp: 2, sumOpenInterest: '1', sumOpenInterestValue: '2' }, { timestamp: 1, sumOpenInterest: '1', sumOpenInterestValue: '2' }])[0]!.time).toBe(1);
  });
  it('history covers 24h at every period', () => { expect(oiHistoryLimit('5m')).toBe(289); expect(oiHistoryLimit('1d')).toBe(30); });
});
