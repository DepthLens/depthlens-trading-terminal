import type { RecordedSnapshot } from './snapshot.js';

// Pure history rules for the read API. Each output mirrors the web app's current database reader exactly:
//   heatmap  → ob_history       (RecordedSnapshot[], one row per `every` seconds, earliest wins)
//   footprint→ ob_footprint     ({ first, cutoff, minutes: [minuteMs, [[bin, buy, sell], …]][] })
//   cvd      → ob_cvd           ({ first, cutoff, minutes: [minuteMs, buyCoin, sellCoin, buyQuote, sellQuote][] })
//   profile  → ob_trade_profile ({ first, cutoff, levels: [price, buy, sell][] })
// Trade time = snapshot ts + the level's second (0–4). An open range (to within the last 60 s) drops its newest
// second and reports it as `cutoff`, so the app adds live trades from there without double counting.
export const CLOSED_AFTER_MS = 60_000;
const SLOT_MS = 5000;

export type RawFootprint = { first: string | null; cutoff: string | null; minutes: [number, [number, number, number][]][] };
export type RawCvd = { first: string | null; cutoff: string | null; minutes: [number, number, number, number, number][] };
export type RawProfile = { first: string | null; cutoff: string | null; levels: [number, number, number][] };
export type Trade = { at: number; price: number; buy: number; sell: number };

const round = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
export const isClosedRange = (to: number, now: number): boolean => to < now - CLOSED_AFTER_MS;

/** Feeds snapshots, emits trades inside [from, to); holds back the newest second until finish() decides. */
export class TradeWindow {
  private first: number | null = null;
  private mx: number | null = null;
  private held: Trade[] = [];
  constructor(private readonly from: number, private readonly to: number, private readonly now: number, private readonly sink: (t: Trade) => void) {}

  feed(s: RecordedSnapshot): void {
    const ts = Date.parse(s.ts);
    if (!(ts >= this.from - SLOT_MS && ts < this.to)) return;
    for (const l of s.trade_levels ?? []) {
      const at = ts + (l[4] ?? 0) * 1000;
      if (at < this.from || at >= this.to) continue;
      const t: Trade = { at, price: l[0], buy: l[1], sell: l[2] };
      if (this.first === null || at < this.first) this.first = at;
      if (this.mx === null || at > this.mx) { for (const h of this.held) this.sink(h); this.held = [t]; this.mx = at; }
      else if (at === this.mx) this.held.push(t);
      else this.sink(t);
    }
  }

  finish(): { first: string | null; cutoff: string | null } {
    const closed = isClosedRange(this.to, this.now);
    if (closed) for (const h of this.held) this.sink(h);
    this.held = [];
    return { first: iso(this.first), cutoff: closed ? iso(this.to) : iso(this.mx) };
  }
}

export class FootprintAgg {
  private minutes = new Map<number, Map<number, [number, number]>>();
  readonly window: TradeWindow;
  constructor(from: number, to: number, private readonly bin: number, now: number) {
    const b = Math.max(bin, 1e-9);
    this.window = new TradeWindow(from, to, now, t => {
      const m = Math.floor(t.at / 60_000) * 60_000, k = Math.floor(t.price / b + 1e-6);
      let row = this.minutes.get(m); if (!row) { row = new Map(); this.minutes.set(m, row); }
      const c = row.get(k); if (c) { c[0] += t.buy; c[1] += t.sell; } else row.set(k, [t.buy, t.sell]);
    });
  }
  result(): RawFootprint {
    const { first, cutoff } = this.window.finish();
    const minutes = [...this.minutes].sort((a, b) => a[0] - b[0]).map(([m, row]): [number, [number, number, number][]] =>
      [m, [...row].sort((a, b) => a[0] - b[0]).map(([k, [b, s]]): [number, number, number] => [k, round(b, 5), round(s, 5)])]);
    return { first, cutoff, minutes };
  }
}

export class CvdAgg {
  private minutes = new Map<number, [number, number, number, number]>();
  readonly window: TradeWindow;
  constructor(from: number, to: number, now: number) {
    this.window = new TradeWindow(from, to, now, t => {
      const m = Math.floor(t.at / 60_000) * 60_000, c = this.minutes.get(m);
      if (c) { c[0] += t.buy; c[1] += t.sell; c[2] += t.buy * t.price; c[3] += t.sell * t.price; }
      else this.minutes.set(m, [t.buy, t.sell, t.buy * t.price, t.sell * t.price]);
    });
  }
  result(): RawCvd {
    const { first, cutoff } = this.window.finish();
    const minutes = [...this.minutes].sort((a, b) => a[0] - b[0])
      .map(([m, [bc, sc, bq, sq]]): [number, number, number, number, number] => [m, round(bc, 6), round(sc, 6), round(bq, 2), round(sq, 2)]);
    return { first, cutoff, minutes };
  }
}

export class ProfileAgg {
  private bins = new Map<number, [number, number]>();
  readonly window: TradeWindow;
  private readonly b: number;
  constructor(from: number, to: number, bin: number, now: number) {
    this.b = Math.max(bin, 1e-9);
    this.window = new TradeWindow(from, to, now, t => {
      const k = Math.round(t.price / this.b), c = this.bins.get(k);
      if (c) { c[0] += t.buy; c[1] += t.sell; } else this.bins.set(k, [t.buy, t.sell]);
    });
  }
  result(): RawProfile {
    const { first, cutoff } = this.window.finish();
    const levels = [...this.bins].sort((a, b) => a[0] - b[0])
      .map(([k, [b, s]]): [number, number, number] => [Number((k * this.b).toPrecision(12)), round(b, 6), round(s, 6)]);
    return { first, cutoff, levels };
  }
}

/** Heatmap rows: one snapshot per `every`-second bucket (the earliest), inside [from, to), paged by offset/limit. */
export class SnapshotThinner {
  readonly rows: RecordedSnapshot[] = [];
  private lastBucket = -Infinity;
  private skipped = 0;
  hasMore = false;
  constructor(private readonly from: number, private readonly to: number, private readonly every: number, private readonly offset: number, private readonly limit: number) {}
  /** Returns false once the page is full (no more hours need reading). */
  feed(s: RecordedSnapshot): boolean {
    if (this.hasMore) return false;
    const t = Date.parse(s.ts);
    if (!(t >= this.from && t < this.to)) return true;
    const bucket = Math.floor(t / 1000 / Math.max(1, this.every));
    if (bucket <= this.lastBucket) return true;
    this.lastBucket = bucket;
    if (this.skipped < this.offset) { this.skipped++; return true; }
    if (this.rows.length >= this.limit) { this.hasMore = true; return false; }
    this.rows.push(s);
    return true;
  }
  /** Newest moment the page covers: the range end when closed and complete, else the end of the last returned slot. */
  coveredUntil(now: number): string | null {
    if (!this.hasMore && isClosedRange(this.to, now)) return new Date(this.to).toISOString();
    const last = this.rows.at(-1);
    return last ? new Date(Math.min(this.to, Date.parse(last.ts) + SLOT_MS)).toISOString() : null;
  }
}

/** Footprint server bin in ticks per timeframe, identical to the web app's baseTicks(). */
export function baseTicks(minutes: number): number {
  if (minutes <= 1) return 5;
  if (minutes <= 5) return 10;
  if (minutes <= 15) return 20;
  if (minutes <= 30) return 25;
  if (minutes <= 60) return 50;
  if (minutes <= 240) return 100;
  return 250;
}

// Convenience wrappers over whole arrays (tests, small ranges).
export function footprintOf(snaps: readonly RecordedSnapshot[], from: number, to: number, bin: number, now: number): RawFootprint {
  const a = new FootprintAgg(from, to, bin, now); for (const s of snaps) a.window.feed(s); return a.result();
}
export function cvdOf(snaps: readonly RecordedSnapshot[], from: number, to: number, now: number): RawCvd {
  const a = new CvdAgg(from, to, now); for (const s of snaps) a.window.feed(s); return a.result();
}
export function profileOf(snaps: readonly RecordedSnapshot[], from: number, to: number, bin: number, now: number): RawProfile {
  const a = new ProfileAgg(from, to, bin, now); for (const s of snaps) a.window.feed(s); return a.result();
}
