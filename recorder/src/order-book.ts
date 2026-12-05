// Local Binance USD-M order book kept in sync with the diff depth stream.
// Protocol (Binance futures docs): buffer events, fetch a REST snapshot, drop events with u < lastUpdateId,
// the first applied event must have U <= lastUpdateId <= u, then every event's pu must equal the previous u.
// Anything else is a sequence gap: the caller discards the book and resyncs from a fresh snapshot.
export type RawLevel = [string, string];
export type DepthEvent = { U: number; u: number; pu: number; b: RawLevel[]; a: RawLevel[] };
export type PushResult = 'buffered' | 'applied' | 'ignored' | 'gap';

const MAX_BUFFER = 20_000;

export class LocalBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  private state: 'waiting' | 'first' | 'live' = 'waiting';
  private snapshotId = 0;
  private lastU = 0;
  private buffer: DepthEvent[] = [];

  /** True once a snapshot is loaded and no gap has been seen since. */
  get ready(): boolean { return this.state !== 'waiting'; }
  get bufferSize(): number { return this.buffer.length; }

  reset(): void {
    this.bids.clear(); this.asks.clear();
    this.state = 'waiting'; this.snapshotId = 0; this.lastU = 0; this.buffer = [];
  }

  push(ev: DepthEvent): PushResult {
    if (this.state === 'waiting') {
      this.buffer.push(ev);
      if (this.buffer.length > MAX_BUFFER) this.buffer.shift();
      return 'buffered';
    }
    if (this.state === 'first') {
      if (ev.u < this.snapshotId) return 'ignored';
      if (ev.U > this.snapshotId) return 'gap';
      this.apply(ev); this.state = 'live';
      return 'applied';
    }
    if (ev.u <= this.lastU) return 'ignored';
    if (ev.pu !== this.lastU) return 'gap';
    this.apply(ev);
    return 'applied';
  }

  /** Load a REST snapshot and replay buffered events. Returns 'gap' when the buffer cannot bridge the snapshot. */
  loadSnapshot(lastUpdateId: number, bids: RawLevel[], asks: RawLevel[]): 'ok' | 'gap' {
    const pending = this.buffer;
    this.bids.clear(); this.asks.clear(); this.buffer = [];
    for (const [p, q] of bids) { const qty = Number(q); if (qty > 0) this.bids.set(Number(p), qty); }
    for (const [p, q] of asks) { const qty = Number(q); if (qty > 0) this.asks.set(Number(p), qty); }
    this.snapshotId = lastUpdateId; this.lastU = lastUpdateId; this.state = 'first';
    for (const ev of pending) {
      if (this.push(ev) === 'gap') { this.reset(); return 'gap'; }
    }
    return 'ok';
  }

  bestBid(): number { let best = 0; for (const p of this.bids.keys()) if (p > best) best = p; return best; }
  bestAsk(): number { let best = Infinity; for (const p of this.asks.keys()) if (p < best) best = p; return best === Infinity ? 0 : best; }

  private apply(ev: DepthEvent): void {
    for (const [p, q] of ev.b) { const qty = Number(q), price = Number(p); if (qty > 0) this.bids.set(price, qty); else this.bids.delete(price); }
    for (const [p, q] of ev.a) { const qty = Number(q), price = Number(p); if (qty > 0) this.asks.set(price, qty); else this.asks.delete(price); }
    this.lastU = ev.u;
  }
}
