import { describe, expect, it } from 'vitest';
import { LocalBook, type DepthEvent } from '../src/order-book.js';

const ev = (U: number, u: number, pu: number, b: [string, string][] = [], a: [string, string][] = []): DepthEvent => ({ U, u, pu, b, a });

describe('order book sync', () => {
  it('buffers until the snapshot, drops stale events and applies the bridging one', () => {
    const book = new LocalBook();
    expect(book.push(ev(90, 95, 89, [['99', '9']]))).toBe('buffered');   // u < lastUpdateId: dropped
    expect(book.push(ev(96, 105, 95, [['100', '2']]))).toBe('buffered'); // bridges 100
    expect(book.loadSnapshot(100, [['100', '1'], ['99', '1']], [['101', '1']])).toBe('ok');
    expect(book.bids.get(100)).toBe(2);
    expect(book.bids.get(99)).toBe(1);
    expect(book.push(ev(106, 110, 105, [], [['101', '0'], ['102', '3']]))).toBe('applied');
    expect(book.asks.has(101)).toBe(false);
    expect(book.bestBid()).toBe(100);
    expect(book.bestAsk()).toBe(102);
  });

  it('reports a gap when pu does not follow the previous u', () => {
    const book = new LocalBook();
    book.loadSnapshot(100, [['100', '1']], [['101', '1']]);
    expect(book.push(ev(95, 101, 94))).toBe('applied');
    expect(book.push(ev(103, 104, 102))).toBe('gap');
  });

  it('reports a gap when the snapshot is older than the buffered stream', () => {
    const book = new LocalBook();
    book.push(ev(200, 210, 199));
    expect(book.loadSnapshot(100, [], [])).toBe('gap');
    expect(book.ready).toBe(false);
  });
});
