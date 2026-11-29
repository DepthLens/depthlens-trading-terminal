import { describe, it, expect } from 'vitest';
import { pickActive } from '@/lib/landing-clips';
import { initialState, withToolParam } from '@/lib/terminal-state';
describe('landing clips', () => {
  it('runs only the most visible clip', () => { expect(pickActive(new Map([['a', .4], ['b', .9], ['c', .6]]))).toBe('b'); });
  it('runs nothing when no clip is mostly visible', () => { expect(pickActive(new Map([['a', .1]]))).toBeNull(); });
  it('Try it link switches the tool on', () => { expect(withToolParam(initialState(), 'Flow Radar').tools['Flow Radar']).toBe(true); });
  it('ignores unknown tool names', () => { expect(withToolParam(initialState(), 'Nope').tools['Nope']).toBeUndefined(); });
});
import { makeSeries, barAt, radarMarks, L } from '@/lib/landing-clips';
describe('landing clip data', () => {
  it('series loops seamlessly (last close equals first open)', () => { const s = makeSeries(); expect(Math.abs(s[s.length - 1]!.close - s[0]!.open)).toBeLessThan(0.01); });
  it('bars repeat every loop', () => { expect(barAt(5).close).toBe(barAt(5 + L).close); });
  it('Flow Radar marks come from the real engine, not every turn', () => { const m = radarMarks(); expect(m.setups.size + m.pats.size).toBeGreaterThan(0); expect(m.setups.size + m.pats.size).toBeLessThan(L / 2); });
});
import { bubbleR } from '@/lib/landing-clips';
describe('landing preview bubbles', () => {
  it('typical trades stay small, only the largest reach the max', () => { expect(bubbleR(0.2)).toBeLessThan(2); expect(bubbleR(1)).toBe(6); });
});
import { footprintCandle, heatBubble, heatBubbleRadii, HEAT_PREVIEW_SCALE, whaleEvents } from '@/lib/landing-clips';
import { bubbleRadius } from '@/lib/heatmap-bubbles';
describe('landing previews use the terminal rules', () => {
  it('landing heatmap bubbles are 1.5–2× the terminal size; terminal sizing is unchanged', () => {
    expect(HEAT_PREVIEW_SCALE).toBeGreaterThanOrEqual(1.5); expect(HEAT_PREVIEW_SCALE).toBeLessThanOrEqual(2);
    expect(heatBubble({ buy: 6e4, sell: 6e4 })).toBeCloseTo(bubbleRadius(4e4, 4e4) * HEAT_PREVIEW_SCALE, 6);
    expect(bubbleRadius(4e4, 4e4)).toBe(2); expect(bubbleRadius(2e5, 4e4)).toBeCloseTo(Math.sqrt(10), 6);
  });
  it('footprint preview candles are full clusters whose bid + ask equals the candle volume', () => {
    for (const k of [0, 9, 23, 41]) { const fp = footprintCandle(k, 50), bar = barAt(k);
      expect(fp.rows.length).toBeGreaterThanOrEqual(3); expect(fp.poc).not.toBeNull(); expect(fp.bid + fp.ask).toBeCloseTo(bar.volume, 6); expect(fp.ask).toBeCloseTo(bar.takerBuy, 6); }
  });
  it('heatmap bubbles stay mostly small; only a few reach a large size', () => {
    const r = heatBubbleRadii(); expect(r.length).toBeGreaterThan(50);
    expect(r.filter(x => x <= 6.5).length / r.length).toBeGreaterThan(.8); expect(Math.max(...r)).toBeLessThanOrEqual(18);
    expect(Math.min(...r)).toBeGreaterThanOrEqual(3); expect(Math.max(...r)).toBeGreaterThan(Math.min(...r) * 1.8);
  });
  it('whale preview only marks the large trades, not every bar', () => {
    const bars = Array.from({ length: 30 }, (_, i) => barAt(i)); const ev = whaleEvents(bars, 29, 1);
    expect(ev.length).toBeGreaterThan(3); expect(ev.length).toBeLessThan(60); expect(ev.every(e => e.notional >= 60000)).toBe(true);
  });
});
