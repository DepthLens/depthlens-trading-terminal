import { describe, expect, it } from 'vitest';
import { TOOL_GROUPS, allToolsOff, filterGroups } from '@/lib/tools-panel';
import { LONG_WINDOWS } from '@/lib/heatmap-recorded';

describe('tools panel', () => {
  it('groups tools in the requested order', () => {
    expect(TOOL_GROUPS.map(g => g.title)).toEqual(['Chart', 'Order book', 'Trades & delta', 'Pressure & flow', 'Derivatives', 'Setups']);
  });
  it('search filters tools by name', () => {
    expect(filterGroups('cvd').flatMap(g => g.rows.map(r => r.id))).toEqual(['CVD']);
  });
  it('turn all off switches tools off', () => {
    expect(allToolsOff({ Heatmap: true })['Heatmap']).toBe(false);
  });
  it('Candle countdown and Control & Attack bars are no longer in the menu', () => {
    const ids = TOOL_GROUPS.flatMap(g => g.rows.map(r => r.id));
    expect(ids).not.toContain('Candle timer');
    expect(ids).not.toContain('Control & Attack bars');
  });
  it('heatmap long windows are 4h only (24h and 7d removed)', () => {
    expect([...LONG_WINDOWS]).toEqual([240]);
  });
});
