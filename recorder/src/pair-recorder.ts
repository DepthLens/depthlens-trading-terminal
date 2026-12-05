import { buildGrid, type Grid } from './grid.js';
import { errText, log } from './log.js';
import { LocalBook, type DepthEvent, type RawLevel } from './order-book.js';
import { getJson } from './rest.js';
import { buildSnapshot, type RecordedSnapshot } from './snapshot.js';
import { ReconnectingSocket } from './socket.js';
import { SLOT_MS, TradeSlots, slotOf, type AggTrade } from './trades.js';

// Records one pair: a diff-depth socket feeding the local book and an aggTrade socket feeding 5s trade slots.
// Each 5s slot gets the book grid captured at its start; the slot is written 2s after it ends so trailing trades land.
const GRACE_MS = 2000;
const BACKFILL_HOLD_MS = 120_000; // while recovering missed trades, hold slots up to this age
const MAX_BACKFILL_TRADES = 300_000;

type RawAgg = { a: number; p: string; q: string; f: number; l: number; T: number; m: boolean };
type Endpoints = { binanceRest: string; depthWs: string; tradeWs: string };

export class PairRecorder {
  private book = new LocalBook();
  private trades = new TradeSlots();
  private grids = new Map<number, Grid>();
  private depthSock: ReconnectingSocket;
  private tradeSock: ReconnectingSocket;
  private stopped = false;
  private syncing = false;
  private lastAggId: number | null = null;
  private backfilling = false;
  private liveQueue: AggTrade[] = [];
  private finalizedUpTo = -Infinity;
  readonly startedAt = Date.now();
  resyncs = 0;
  tradeGaps = 0;
  lostTrades = 0;
  lateTradesDropped = 0;
  snapshots = 0;
  lastSnapshotTs: string | null = null;
  lastSnapshotAt: number | null = null;
  lastTradeAt: number | null = null;
  lastBookSyncAt: number | null = null;

  constructor(readonly symbol: string, private readonly ep: Endpoints, private readonly emit: (symbol: string, snap: RecordedSnapshot) => void) {
    const lower = symbol.toLowerCase();
    this.depthSock = new ReconnectingSocket(`${ep.depthWs}?streams=${lower}@depth@100ms`, `${symbol} depth`, {
      onOpen: () => { this.book.reset(); this.sync(); },
      onClose: () => this.book.reset(),
      onMessage: m => this.onDepth(m),
    });
    this.tradeSock = new ReconnectingSocket(`${ep.tradeWs}?streams=${lower}@aggTrade`, `${symbol} trades`, { onMessage: m => this.onTrade(m) });
  }

  start(): void { this.depthSock.start(); this.tradeSock.start(); }

  /** Close both feeds and write every slot still held (used when the pair leaves the set or on shutdown). */
  stop(): void {
    this.stopped = true;
    this.depthSock.stop(); this.tradeSock.stop();
    this.finalize(Date.now() + SLOT_MS * 2, true);
  }

  /** Called when a new 5s slot starts: capture the book grid for it. */
  tick(slotStart: number): void {
    if (!this.book.ready) return;
    const grid = buildGrid(this.book.bids, this.book.asks, this.book.bestBid(), this.book.bestAsk());
    if (grid) this.grids.set(slotStart, grid);
  }

  /** Emit every slot that ended at least GRACE_MS ago (held back while missed trades are being recovered). */
  finalize(now: number, force = false): void {
    const starts = [...new Set([...this.grids.keys(), ...this.trades.starts()])].sort((a, b) => a - b);
    for (const s of starts) {
      if (s + SLOT_MS + GRACE_MS > now) break;
      if (!force && this.backfilling && now - s < BACKFILL_HOLD_MS) break;
      const snap = buildSnapshot(s, this.grids.get(s) ?? null, this.trades.take(s));
      this.grids.delete(s);
      if (s > this.finalizedUpTo) this.finalizedUpTo = s;
      if (!snap) continue;
      this.snapshots++; this.lastSnapshotTs = snap.ts; this.lastSnapshotAt = Date.now();
      this.emit(this.symbol, snap);
    }
  }

  status() {
    const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);
    return {
      symbol: this.symbol,
      depthConnected: this.depthSock.alive,
      tradesConnected: this.tradeSock.alive,
      bookSynced: this.book.ready,
      lastSnapshotTs: this.lastSnapshotTs,
      lastSnapshotWrittenAt: iso(this.lastSnapshotAt),
      lastTradeAt: iso(this.lastTradeAt),
      lastBookSyncAt: iso(this.lastBookSyncAt),
      snapshots: this.snapshots,
      bookResyncs: this.resyncs,
      depthReconnects: this.depthSock.reconnects,
      tradeReconnects: this.tradeSock.reconnects,
      tradeGapsRecovered: this.tradeGaps,
      tradesLost: this.lostTrades,
      lateTradesDropped: this.lateTradesDropped,
      recoveringTrades: this.backfilling,
    };
  }

  // ---- order book ----
  private onDepth(msg: unknown): void {
    const d = (msg as { data?: { e?: string; U: number; u: number; pu: number; b: RawLevel[]; a: RawLevel[] } }).data;
    if (!d || d.e !== 'depthUpdate') return;
    const ev: DepthEvent = { U: d.U, u: d.u, pu: d.pu, b: d.b, a: d.a };
    const r = this.book.push(ev);
    if (r === 'gap') {
      this.resyncs++;
      log.warn('order book out of sequence, resyncing', { symbol: this.symbol });
      this.book.reset(); this.book.push(ev); this.sync();
    } else if (r === 'buffered') this.sync();
  }

  private sync(): void {
    if (this.syncing || this.stopped) return;
    this.syncing = true;
    void (async () => {
      let attempt = 0;
      try {
        while (!this.stopped && this.depthSock.alive && !this.book.ready) {
          await new Promise(r => setTimeout(r, attempt === 0 ? 400 : Math.min(30_000, 1000 * 2 ** attempt)));
          if (this.stopped || !this.depthSock.alive || this.book.ready) break;
          try {
            const snap = await getJson<{ lastUpdateId: number; bids: RawLevel[]; asks: RawLevel[] }>(this.ep.binanceRest, `/fapi/v1/depth?symbol=${this.symbol}&limit=1000`, 20);
            if (this.book.loadSnapshot(snap.lastUpdateId, snap.bids, snap.asks) === 'ok') {
              this.lastBookSyncAt = Date.now();
              log.info('order book synced', { symbol: this.symbol, lastUpdateId: snap.lastUpdateId });
            } else log.warn('depth snapshot did not bridge the stream, retrying', { symbol: this.symbol });
          } catch (e) { log.warn('depth snapshot failed', { symbol: this.symbol, error: errText(e) }); }
          attempt = Math.min(attempt + 1, 5);
        }
      } finally { this.syncing = false; }
    })();
  }

  // ---- trades ----
  private onTrade(msg: unknown): void {
    const d = (msg as { data?: RawAgg & { e?: string } }).data;
    if (!d || d.e !== 'aggTrade') return;
    this.handleTrade(toTrade(d));
  }

  private handleTrade(t: AggTrade): void {
    if (this.backfilling) { this.liveQueue.push(t); return; }
    if (this.lastAggId !== null) {
      if (t.a <= this.lastAggId) return;
      if (t.a > this.lastAggId + 1) { this.liveQueue.push(t); void this.backfill(this.lastAggId + 1, t.a - 1); return; }
    }
    this.accept(t);
  }

  private accept(t: AggTrade): void {
    if (slotOf(t.T) <= this.finalizedUpTo) this.lateTradesDropped++;
    else this.trades.add(t);
    if (this.lastAggId === null || t.a > this.lastAggId) this.lastAggId = t.a;
    this.lastTradeAt = Date.now();
  }

  /** Recover trades missed during a disconnect from REST, in aggTrade-ID order, before resuming live trades. */
  private async backfill(from: number, to: number): Promise<void> {
    this.backfilling = true;
    const missing = to - from + 1;
    log.warn('trade gap detected, recovering from REST', { symbol: this.symbol, fromId: from, toId: to, missing });
    let next = from, failures = 0;
    try {
      if (missing > MAX_BACKFILL_TRADES) throw new Error(`gap of ${missing} trades is too large to recover`);
      while (next <= to && !this.stopped) {
        try {
          const rows = await getJson<RawAgg[]>(this.ep.binanceRest, `/fapi/v1/aggTrades?symbol=${this.symbol}&fromId=${next}&limit=1000`, 20);
          failures = 0;
          if (!rows.length) break;
          for (const r of rows) if (r.a >= next && r.a <= to) this.accept(toTrade(r));
          next = (rows[rows.length - 1]?.a ?? to) + 1;
          if (rows.length < 1000) break;
        } catch (e) {
          if (++failures >= 8) throw e;
          await new Promise(r => setTimeout(r, Math.min(30_000, 1000 * 2 ** failures)));
        }
      }
      if (next <= to && !this.stopped) { this.lostTrades += to - next + 1; log.error('trade gap only partly recovered', { symbol: this.symbol, lost: to - next + 1 }); }
      else { this.tradeGaps++; log.info('trade gap recovered', { symbol: this.symbol, recovered: missing }); }
    } catch (e) {
      this.lostTrades += to - next + 1;
      log.error('trade gap could not be recovered', { symbol: this.symbol, lost: to - next + 1, error: errText(e) });
    } finally {
      this.lastAggId = Math.max(this.lastAggId ?? 0, to);
      this.backfilling = false;
      const queued = this.liveQueue.sort((a, b) => a.a - b.a);
      this.liveQueue = [];
      for (const t of queued) this.handleTrade(t);
    }
  }
}

function toTrade(r: RawAgg): AggTrade {
  return { a: r.a, p: Number(r.p), q: Number(r.q), T: r.T, sell: r.m, n: Math.max(1, r.l - r.f + 1) };
}
