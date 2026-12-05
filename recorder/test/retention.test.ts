import { describe, expect, it } from 'vitest';
import { oldestKeptDay, parseObjectKey, planRetention } from '../src/retention.js';

describe('retention', () => {
  it('keeps ten UTC days including today: on day eleven, day one goes', () => {
    const day11 = Date.UTC(2026, 11, 11, 1, 0, 0);
    expect(oldestKeptDay(day11)).toBe('2026-12-02');
    const keys = ['2026-12-01', '2026-12-02', '2026-12-11'].flatMap(d => [`depthlens/BTCUSDT/${d}/00.json.gz`, `depthlens/XAUUSDT/${d}/23.json.gz`]);
    const plan = planRetention('depthlens', keys, day11);
    expect(plan.deleteKeys).toEqual(['depthlens/BTCUSDT/2026-12-01/00.json.gz', 'depthlens/XAUUSDT/2026-12-01/23.json.gz']);
    expect(plan.days).toEqual([{ symbol: 'BTCUSDT', day: '2026-12-01', objects: 1 }, { symbol: 'XAUUSDT', day: '2026-12-01', objects: 1 }]);
  });

  it('nothing is deleted on day ten', () => {
    const day10 = Date.UTC(2026, 11, 10, 23, 59, 59);
    expect(planRetention('depthlens', ['depthlens/BTCUSDT/2026-12-01/00.json.gz'], day10).deleteKeys).toEqual([]);
  });

  it('handles month and year boundaries', () => {
    expect(oldestKeptDay(Date.UTC(2027, 0, 3))).toBe('2026-12-25');
  });

  it('only touches recorder hour files under its own prefix', () => {
    expect(parseObjectKey('depthlens', 'depthlens/BTCUSDT/2026-12-01/07.json.gz')).toEqual({ symbol: 'BTCUSDT', day: '2026-12-01', hour: '07' });
    expect(parseObjectKey('depthlens', 'depthlens/BTCUSDT/2026-12-01/07.1796474589777.json.gz')?.hour).toBe('07');
    expect(parseObjectKey('depthlens', 'other/BTCUSDT/2026-12-01/07.json.gz')).toBeNull();
    expect(parseObjectKey('depthlens', 'depthlens/BTCUSDT/notes.txt')).toBeNull();
    const plan = planRetention('depthlens', ['other/BTCUSDT/2020-01-01/00.json.gz', 'depthlens/readme.txt'], Date.UTC(2026, 11, 11));
    expect(plan.deleteKeys).toEqual([]);
  });
});
