import { describe, expect, it } from 'vitest';
import { buildGrid, gridBase, gridStep, GRID_ROWS, rowOf } from '../src/grid.js';

describe('price grid', () => {
  it('picks a 1/2/5 step near 0.015% of mid, matching the SQL recorder', () => {
    expect(gridStep(96_200)).toBe(10);   // raw 14.43 -> 1.443e1 -> 1 x 10
    expect(gridStep(3_400)).toBe(0.5);   // raw 0.51 -> 5 x 0.1
    expect(gridStep(2_650)).toBe(0.2);   // raw 0.3975 -> 2 x 0.1
    expect(gridStep(0.62)).toBe(0.00005); // raw 0.000093 -> 5 x 1e-5
  });

  it('puts the base 75 rows below the mid row', () => {
    expect(gridBase(96_205, 10)).toBe(96_200 - 750);
    expect(rowOf(96_205, gridBase(96_205, 10), 10)).toBe(75);
  });

  it('bins resting size into 150 rows of USDT notional, dropping levels outside the grid', () => {
    const bids: [number, number][] = [[96_199, 2], [96_191, 1], [96_190, 3], [90_000, 100]];
    const asks: [number, number][] = [[96_201, 1.5], [96_209.9, 0.5], [99_000, 50]];
    const g = buildGrid(bids, asks, 96_199, 96_201)!;
    expect(g.mid).toBe(96_200);
    expect(g.step).toBe(10);
    expect(g.base).toBe(95_450);
    expect(g.bids).toHaveLength(GRID_ROWS);
    expect(g.asks).toHaveLength(GRID_ROWS);
    // 96_190..96_199.99 is row 74; 96_200..96_209.99 is row 75.
    expect(g.bids[74]).toBeCloseTo(96_199 * 2 + 96_191 * 1 + 96_190 * 3, 2);
    expect(g.asks[75]).toBeCloseTo(96_201 * 1.5 + 96_209.9 * 0.5, 2);
    const total = (a: number[]) => a.reduce((s, v) => s + v, 0);
    expect(total(g.bids)).toBeCloseTo(g.bids[74]!, 2); // the 90_000 bid fell outside
    expect(total(g.asks)).toBeCloseTo(g.asks[75]!, 2); // the 99_000 ask fell outside
  });

  it('refuses an empty or crossed book', () => {
    expect(buildGrid([], [], 0, 0)).toBeNull();
    expect(buildGrid([], [], 101, 100)).toBeNull();
  });
});
