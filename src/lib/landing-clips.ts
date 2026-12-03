// Browser-safe landing tool previews. One seeded, periodic BTCUSDT-like fixture (no sockets, no network) is fed through
// the terminal's own rules and renderers: footprint-data aggregation + FootprintPrimitive, buildProfile + ProfilePrimitive,
// whale merge rules + WhalePrimitive, LiquidationPrimitive, the heatmap colour scale/LUT and bubble sizes, the DOM ladder
// grouping/wall rules and the Flow Radar engines. Loops every LOOP seconds. `intro` (seconds since the preview started)
// drives the one-time build-up; Infinity draws the finished frame (reduced motion).
import { findSetups, RADAR_DEFAULT, deltaRatio, type RadarBar } from './flow-radar';
import { detectPatterns, type AtlasCandle } from './flow-radar-patterns';
import { scalePos } from './heatmap-pro';
import { colorLut } from './heatmap-view';
import { bubbleRadius } from './heatmap-bubbles';
import { addSegment, addTrade, buildCandle, clusterRowTicks, createStore, FOOTPRINT_DEFAULT, type FootprintCandle } from './footprint-data';
import { autoMultiple, buildLadder, flashes, isWall, median } from './dom-ladder';
import { buildProfile, PROFILE_DEFAULT, RANGE_LABEL } from './volume-profile';
import { appendWhale, mergeWhale, newWhale, whaleLabel, WHALE_DEFAULT, type WhaleEvent, type WhaleTrade } from './whale-data';
import type { LiqBubble } from './liquidation-data';
import { FootprintPrimitive } from './footprint-overlay';
import { ProfilePrimitive } from './chart-overlays';
import { WhalePrimitive } from './whale-overlay';
import { LiquidationPrimitive } from './liquidation-overlay';
import { paint, stageChart, type StageBar } from './landing-stage';

export type ClipKind = 'heatmap' | 'footprint' | 'dom' | 'cvd' | 'profile' | 'whales' | 'liquidations' | 'pressure' | 'radar';
export type Pal = { up: string; down: string; poc: string; va: string; unsplit: string; text: string; muted: string; grid: string; bg: string; border: string; accent: string; heat: string; heatText: string; heatGrid: string; fpText: string; fpOutline: string; shadow: string; gold: string };
type C = CanvasRenderingContext2D;
export type MBar = { time: number; open: number; high: number; low: number; close: number; volume: number; takerBuy: number };

export const L = 64;            // bars in one loop (series is periodic so the loop is seamless)
export const STEP = 3.2;        // seconds per bar (calm, readable pace)
export const LOOP = L * STEP;   // ~2 min
export const INTRO = 2.6;       // seconds of one-time build-up when a preview starts
const N = 44;                   // visible bars
const T0 = Date.UTC(2026, 10, 22, 14, 0);
const AXIS = 54, TAX = 16, TICK = 0.1, MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Seeded BTC-like 1m series: volatility clustering, volume spikes with big moves, taker flow follows direction. Closes wrap to the first open. */
export function makeSeries(seed = 7, n = L, base = 96200): MBar[] {
  const r = rng(seed); const rets: number[] = []; let vol = 0.0009;
  for (let i = 0; i < n; i++) { vol = Math.max(0.0004, Math.min(0.003, vol * 0.85 + 0.00015 + Math.abs(gauss(r)) * 0.0002 + (r() < 0.06 ? 0.0012 : 0))); rets.push(gauss(r) * vol); }
  const mean = rets.reduce((a, b) => a + b, 0) / n; let p = base; const out: MBar[] = [];
  rets.forEach((ret0, i) => {
    const ret = ret0 - mean, o = p, c = o + base * ret, mv = Math.min(4, Math.abs(ret) / 0.0009);
    const hi = Math.max(o, c) * (1 + Math.abs(gauss(r)) * 0.00035), lo = Math.min(o, c) * (1 - Math.abs(gauss(r)) * 0.00035);
    const volume = (40 + 60 * r() + 90 * mv * mv + (r() < 0.08 ? 260 : 0)) * 0.06 * (64250 / base); // same USDT notional at any base price
    const buyFrac = Math.max(0.08, Math.min(0.92, 0.5 + Math.sign(ret) * Math.min(0.2, mv * 0.08) + gauss(r) * 0.04));
    out.push({ time: T0 + i * 60000, open: o, high: hi, low: lo, close: c, volume, takerBuy: volume * buyFrac }); p = c;
  });
  return out;
}
const S = makeSeries();
const VOLS = S.map(b => b.volume).sort((a, z) => a - z), VMAX = VOLS[L - 1]!;
/** Trade bubble radius from a 0..1 size fraction: steep curve so most bubbles stay small and only rare large trades grow. */
export const bubbleR = (frac: number, min = 1.5, max = 6) => min + (max - min) * Math.max(0, Math.min(1, frac)) ** 2.2;
const mod = (k: number) => ((k % L) + L) % L;
const timeOf = (k: number) => T0 + k * 60000;

// Trades inside each bar (open → first extreme → second extreme → close), sized so taker buy/sell volumes match the bar.
type Trade = { f: number; price: number; size: number; sell: boolean };
const tradeCache = new Map<number, Trade[]>();
export function tradesOf(slot: number): Trade[] {
  const s = mod(slot), hit = tradeCache.get(s); if (hit) return hit;
  const b = S[s]!, r = rng(1000 + s), n = Math.round(Math.min(600, Math.max(80, b.volume * 10)));
  const up = b.close >= b.open, knots: [number, number][] = [[0, b.open], [.2 + r() * .15, up ? b.low : b.high], [.6 + r() * .15, up ? b.high : b.low], [1, b.close]];
  const out: Trade[] = []; let bw = 0, sw = 0; const buyP = b.takerBuy / b.volume, span = b.high - b.low;
  for (let i = 0; i < n; i++) {
    const f = (i + 1) / n; let j = 1; while (j < 3 && f > knots[j]![0]) j++;
    const [f0, p0] = knots[j - 1]!, [f1, p1] = knots[j]!, base = p0 + (p1 - p0) * (f - f0) / (f1 - f0 || 1);
    const px = i === n - 1 ? b.close : Math.min(b.high, Math.max(b.low, base + gauss(r) * span * .04));
    const sell = r() > buyP, size = Math.exp(gauss(r) * .8);
    out.push({ f, price: Math.round(px / TICK) * TICK, size, sell }); if (sell) sw += size; else bw += size;
  }
  const kb = bw ? b.takerBuy / bw : 0, ks = sw ? (b.volume - b.takerBuy) / sw : 0;
  for (const t of out) t.size *= t.sell ? ks : kb;
  tradeCache.set(s, out); return out;
}
/** Bar at unrolled index k; while forming (formP < 1) it is built from the trades printed so far. */
export function barAt(k: number, formP = 1): MBar {
  const b = S[mod(k)]!; if (formP >= 1) return { ...b, time: timeOf(k) };
  let hi = b.open, lo = b.open, c = b.open, v = 0, buy = 0;
  for (const t of tradesOf(k)) { if (t.f > formP) break; hi = Math.max(hi, t.price); lo = Math.min(lo, t.price); c = t.price; v += t.size; if (!t.sell) buy += t.size; }
  return { time: timeOf(k), open: b.open, high: hi, low: lo, close: c, volume: v, takerBuy: buy };
}
function windowAt(t: number, n = N) { const e = t / STEP, last = Math.floor(e), f = e - last; return Array.from({ length: n }, (_, j) => { const k = last - (n - 1) + j; return barAt(k, k === last ? f : 1); }); }

// Flow Radar: run the real engines once on the unrolled series and keep events by series slot.
let radarCache: { setups: Map<number, { side: 'buy' | 'sell'; entry: number; stop: number; target: number }>; pats: Map<number, { side: 1 | -1; label: string }> } | null = null;
export function radarMarks() {
  if (radarCache) return radarCache;
  const reps = 8, H = 3600000, bars: RadarBar[] = [];
  for (let i = 0; i < L * reps; i++) { const b = S[i % L]!; bars.push({ ...b, time: T0 + i * H }); }
  const s = { ...RADAR_DEFAULT, vz: 2.2, dr: 0.25, sweep: false };
  const setups = new Map<number, { side: 'buy' | 'sell'; entry: number; stop: number; target: number }>();
  for (const x of findSetups(bars, s)) { const i = Math.round((x.time - T0) / H); if (i >= L * 2) setups.set(i % L, x); }
  const pats = new Map<number, { side: 1 | -1; label: string }>();
  const atlas: AtlasCandle[] = bars.map(b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, delta: 2 * b.takerBuy - b.volume }));
  for (const e of detectPatterns(atlas, '1h')) if (e.index >= L * 2 && !setups.has(e.index % L)) pats.set(e.index % L, { side: e.side, label: e.label });
  return (radarCache = { setups, pats });
}

// ---------- chart chrome shared by the candle-based previews (lightweight-charts look) ----------
const alpha = (col: string, a: number) => `color-mix(in srgb, ${col} ${Math.round(a * 100)}%, transparent)`;
const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const niceStep = (raw: number) => { const e = 10 ** Math.floor(Math.log10(raw)), f = raw / e; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * e; };
const compact = (n: number) => { const a = Math.abs(n), s = n < 0 ? '-' : ''; return a >= 1e9 ? `${s}${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${s}${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${s}${(a / 1e3).toFixed(1)}K` : a >= 100 ? `${s}${a.toFixed(0)}` : a >= 1 ? `${s}${a.toFixed(2)}` : a > 0 ? `${s}${a.toPrecision(2)}` : ''; };
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19);
type F = { x1: number; top: number; bot: number; lo: number; hi: number; sp: number };
const yOf = (f: F, v: number) => f.top + (f.hi - v) / (f.hi - f.lo) * (f.bot - f.top);
const xOf = (f: F, i: number) => (i + .5) * f.sp;
const kOf = (b: MBar) => Math.round((b.time - T0) / 60000);
const priceStep = (f: F) => niceStep((f.hi - f.lo) / Math.max(2, (f.bot - f.top) / 44));
const timeEvery = (sp: number) => [1, 2, 5, 10, 15, 30, 60].find(e => e * sp >= 84) ?? 60;
function fit(bs: MBar[], x1: number, top: number, bot: number, m = .08): F {
  let lo = Infinity, hi = -Infinity; for (const b of bs) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }
  const pad = (hi - lo || 1) * m; return { x1, top, bot, lo: lo - pad, hi: hi + pad, sp: x1 / bs.length };
}
function grid(c: C, f: F, p: Pal, bs: MBar[]) {
  c.strokeStyle = p.grid; c.lineWidth = 1; c.beginPath(); const st = priceStep(f), every = timeEvery(f.sp);
  for (let v = Math.ceil(f.lo / st) * st; v <= f.hi; v += st) { const y = Math.round(yOf(f, v)) + .5; c.moveTo(0, y); c.lineTo(f.x1, y); }
  bs.forEach((b, i) => { if (kOf(b) % every) return; const x = Math.round(xOf(f, i)) + .5; c.moveTo(x, 0); c.lineTo(x, f.bot); });
  c.stroke();
}
function drawCandles(c: C, f: F, bs: MBar[], p: Pal, count = bs.length) {
  const bw = Math.max(1, Math.min(f.sp * .72, 16));
  for (let i = 0; i < Math.min(count, bs.length); i++) { const b = bs[i]!, x = Math.round(xOf(f, i)), col = b.close >= b.open ? p.up : p.down;
    c.fillStyle = col; c.fillRect(x, yOf(f, b.high), 1, Math.max(1, yOf(f, b.low) - yOf(f, b.high)));
    const y1 = yOf(f, Math.max(b.open, b.close)); c.fillRect(Math.round(x + .5 - bw / 2), y1, Math.round(bw), Math.max(1, yOf(f, Math.min(b.open, b.close)) - y1)); }
}
/** Right price scale, bottom time scale and the live price line with its axis tag and candle countdown. */
function axes(c: C, f: F, right: number, ty: number, bs: MBar[], p: Pal, o: { last?: MBar | null | undefined; timer?: number; time?: boolean } = {}) {
  c.strokeStyle = p.border; c.lineWidth = 1; c.beginPath(); c.moveTo(f.x1 + .5, 0); c.lineTo(f.x1 + .5, ty); if (o.time !== false) { c.moveTo(0, ty + .5); c.lineTo(right, ty + .5); } c.stroke();
  c.font = `10px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.muted;
  const st = priceStep(f); for (let v = Math.ceil(f.lo / st) * st; v <= f.hi; v += st) { const y = yOf(f, v); if (y < f.top + 5 || y > f.bot - 5) continue; c.fillText(v.toFixed(1), f.x1 + 6, y); }
  if (o.time !== false) { c.textAlign = 'center'; const every = timeEvery(f.sp); bs.forEach((b, i) => { if (kOf(b) % every) return; const x = xOf(f, i); if (x > 16 && x < f.x1 - 16) c.fillText(hhmm(b.time), x, ty + TAX / 2 + 1); }); }
  if (o.last) {
    const b = o.last, y = Math.round(yOf(f, b.close)) + .5, col = b.close >= b.open ? p.up : p.down;
    c.strokeStyle = col; c.setLineDash([2, 3]); c.beginPath(); c.moveTo(0, y); c.lineTo(f.x1, y); c.stroke(); c.setLineDash([]);
    c.fillStyle = col; c.fillRect(f.x1 + 1, y - 8, right - f.x1 - 1, 16); c.fillStyle = p.bg; c.font = `bold 10px ${MONO}`; c.textAlign = 'left'; c.fillText(b.close.toFixed(1), f.x1 + 6, y);
    if (o.timer !== undefined) { const s = Math.max(0, Math.ceil((1 - o.timer) * 60)); c.globalAlpha = .82; c.fillStyle = col; c.fillRect(f.x1 + 1, y + 8, right - f.x1 - 1, 14); c.globalAlpha = 1; c.fillStyle = p.bg; c.font = `10px ${MONO}`; c.fillText(`00:${String(s % 60).padStart(2, '0')}`, f.x1 + 6, y + 15); }
  }
}
const formingP = (t: number) => { const e = t / STEP; return { lastK: Math.floor(e), fp: e - Math.floor(e) }; };
const stageOf = (f: F, bars: StageBar[], h: number) => stageChart({ width: f.x1, height: h, spacing: f.sp, bars, x: i => xOf(f, i), y: v => yOf(f, v), price: y => f.hi - (y - f.top) / (f.bot - f.top) * (f.hi - f.lo) });
const stageBars = (bs: MBar[], count = bs.length): StageBar[] => bs.slice(0, count).map(b => ({ time: b.time / 1000, open: b.open, high: b.high, low: b.low, close: b.close }));
function label(c: C, p: Pal, text: string, x: number, y: number, col = p.muted) { c.font = `10px ${MONO}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(text, x, y); }

// ---------- Heatmap: book columns on the terminal's colour scale (log percentile, gamma 2.4) and LUT ----------
const CPB = 8, HC = L * CPB, HB = 4, HR = 200, HLO = 3e4, HHI = 3e6;
type Sub = { close: number; buy: number; sell: number; vwap: number };
let subs: Sub[] | null = null;
function heatSubs(): Sub[] {
  if (subs) return subs; const out: Sub[] = []; let last = S[0]!.open;
  for (let s = 0; s < L; s++) { const ts = tradesOf(s); for (let q = 0; q < CPB; q++) { let buy = 0, sell = 0, pv = 0, v = 0;
    for (const t of ts) { if (t.f <= q / CPB || t.f > (q + 1) / CPB) continue; const n = t.size * t.price; if (t.sell) sell += n; else buy += n; pv += t.price * t.size; v += t.size; last = t.price; }
    out.push({ close: last, buy, sell, vwap: v ? pv / v : last }); } }
  return (subs = out);
}
type Wall = { price: number; from: number; len: number; size: number };
let walls: Wall[] | null = null;
function heatWalls(): Wall[] {
  if (walls) return walls; const sb = heatSubs(), r = rng(99), out: Wall[] = [];
  for (let i = 0; i < 46; i++) {
    const big = i < 12, from = Math.floor(r() * HC), at = sb[from]!.close, side = r() < .5 ? 1 : -1;
    const price = Math.round((at + side * at * (big ? .0008 + r() * .003 : .0004 + r() * .0025)) / HB) * HB, life = big ? 140 + Math.floor(r() * 260) : 24 + Math.floor(r() * 80);
    let len = 0; while (len < life && Math.sign(price - sb[(from + len) % HC]!.close) === side) len++; // consumed when price trades through
    out.push({ price, from, len, size: big ? 1.4e6 + r() * 2.6e6 : 2.5e5 + r() * 6e5 });
  }
  return (walls = out);
}
const heatCache = new Map<number, { r0: number; v: Float32Array }>();
function heatColumn(jm: number) {
  const hit = heatCache.get(jm); if (hit) return hit;
  const mid = heatSubs()[jm]!.close, r0 = Math.round(mid / HB) - HR, v = new Float32Array(HR * 2 + 1), blk = jm / 64, b0 = Math.floor(blk), fr = blk - b0, sm = fr * fr * (3 - 2 * fr);
  for (let i = 0; i < v.length; i++) {
    const row = r0 + i, d = Math.abs(row * HB - mid); if (d < HB * 1.5) continue;
    const q = row / 5, qi = Math.floor(q), qu = q - qi, qs = qu * qu * (3 - 2 * qu), nz = (b: number) => hash(qi, b % 8) * (1 - qs) + hash(qi + 1, b % 8) * qs;
    const n = nz(b0) * (1 - sm) + nz(b0 + 1) * sm; v[i] = 1.5e5 * (1 + d / mid * 220) * (.35 + 1.65 * n * n);
  }
  for (const w of heatWalls()) { const age = (((jm - w.from) % HC) + HC) % HC; if (age >= w.len) continue; const i = Math.round(w.price / HB) - r0; if (i < 1 || i >= v.length - 1) continue;
    const s = w.size * Math.min(1, (age + 1) / 6); v[i] = Math.max(v[i]!, s); v[i - 1] = Math.max(v[i - 1]!, s * .3); v[i + 1] = Math.max(v[i + 1]!, s * .3); }
  if (heatCache.size > 1500) heatCache.clear(); const col = { r0, v }; heatCache.set(jm, col); return col;
}
let off: { cv: HTMLCanvasElement; cx: CanvasRenderingContext2D; img: ImageData } | null = null;
function offscreen(w: number, h: number) {
  if (off && off.img.width === w && off.img.height === h) return off;
  const cv = off?.cv ?? document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d')!; off = { cv, cx, img: cx.createImageData(w, h) }; return off;
}
/** Per-second-equivalent notional of a heatmap column's trades (a column holds 7.5 s of the bar). */
/** Landing preview only: the terminal's bubble size × HEAT_PREVIEW_SCALE so bubbles read clearly in the small card (terminal sizes unchanged). */
export const HEAT_PREVIEW_SCALE = 2.2;
// Keeps the original 2px floor (before × scale) so small/large contrast survives in the card.
export const heatBubble = (s: Pick<Sub, 'buy' | 'sell'>) => { const n = (s.buy + s.sell) / 3; return bubbleRadius(n, 4e4) > 0 ? Math.min(21, Math.max(2, Math.sqrt(n / 2e4))) * HEAT_PREVIEW_SCALE : 0; };
export const heatBubbleRadii = () => heatSubs().map(heatBubble).filter(r => r > 0);
function splitBubble(c: C, x: number, y: number, r: number, share: number, p: Pal) {
  c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.clip(); c.globalAlpha = .92;
  c.fillStyle = p.down; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.fillStyle = p.up; c.fillRect(x - r, y - r, 2 * r, 2 * r * share);
  const gr = c.createRadialGradient(x - r * .35, y - r * .4, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(.55, 'rgba(255,255,255,.06)'); gr.addColorStop(1, 'rgba(0,0,0,.28)');
  c.fillStyle = gr; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.restore();
}

// ---------- footprint: real store + buildCandle per bar, cached for closed bars ----------
let fpGroup = 0;
const fpCache = new Map<string, FootprintCandle>();
export function footprintCandle(k: number, group: number, formP = 1): FootprintCandle {
  const key = `${mod(k)}:${group}`, hit = formP >= 1 ? fpCache.get(key) : undefined; if (hit) return hit;
  const store = createStore(TICK), t0 = timeOf(k);
  for (const tr of tradesOf(k)) { if (tr.f > formP) break; addTrade(store, t0 + tr.f * 59000, tr.price, tr.size, tr.sell); }
  addSegment(store, t0, t0 + 59999);
  const fp = buildCandle(store, t0, 1, group, FOOTPRINT_DEFAULT.ratio, 'coin');
  if (formP >= 1) { if (fpCache.size > 600) fpCache.clear(); fpCache.set(key, fp); }
  return fp;
}

// ---------- whales: real merge rules on the fixture's trades, Fixed threshold ----------
export const WHALE_MIN = 60000;
export function whaleEvents(bs: MBar[], lastK: number, fp: number, shown = bs.length): WhaleEvent[] {
  const out: WhaleEvent[] = [];
  bs.forEach((_, i) => { if (i >= shown) return; const k = lastK - (bs.length - 1) + i, lim = i === bs.length - 1 ? fp : 1, t0 = timeOf(k);
    tradesOf(k).forEach((tr, q) => { if (tr.f > lim || tr.size * tr.price < WHALE_MIN) return;
      const wt: WhaleTrade = { id: `${k}:${q}`, time: t0 + tr.f * 59000, price: tr.price, quantity: tr.size, side: tr.sell ? 'Sell' : 'Buy' };
      const last = out[out.length - 1]; if (last && mergeWhale(last, wt, TICK)) appendWhale(last, wt); else out.push(newWhale(wt)); }); });
  return out.reverse();
}

// ---------- DOM: synthetic book through buildLadder / median / isWall / flashes ----------
let domMult = 0;
function domBook(bb: number, ba: number, row: number, n: number, slow: number) {
  const bids = new Map<number, number>(), asks = new Map<number, number>(), step = Math.max(TICK, Math.round(row / 5 / TICK) * TICK), m = Math.ceil((n + 1) * row / step);
  const size = (lv: number) => { const q = Math.round(lv / step), live = hash(q, slow); return (.25 + hash(q, 3) ** 2 * 2) * (.85 + .3 * live) * (live > .985 ? 2.6 : 1) * (hash(Math.floor(lv / row), 41) > .93 ? 7 + hash(q, 9) * 6 : 1); };
  for (let i = 0; i < m; i++) { const b = Math.round((bb - i * step) / TICK) * TICK, a = Math.round((ba + i * step) / TICK) * TICK; bids.set(b, size(b)); asks.set(a, size(a)); }
  return { bids, asks };
}
function domPanel(c: C, ox: number, W: number, h: number, t: number, p: Pal, g: number, price: number, dir: number) {
  c.save(); c.translate(ox, 0); c.fillStyle = p.bg; c.fillRect(0, 0, W, h); c.strokeStyle = p.border; c.beginPath(); c.moveTo(.5, 0); c.lineTo(.5, h); c.stroke();
  const rowH = 18, head = 60, n = Math.max(4, Math.floor(((h - head - 4) / rowH - 1) / 2));
  domMult = autoMultiple(price, TICK, n, domMult); const row = domMult * TICK, bb = Math.floor(price / TICK + 1e-9) * TICK, ba = bb + TICK, slow = Math.floor(t * 2);
  const bk = domBook(bb, ba, row, n, slow), Lr = buildLadder(bk.bids, bk.asks, bb, ba, row, n);
  const pb = domBook(bb, ba, row, n, slow - 1), Lp = t * 2 - slow < .7 ? buildLadder(pb.bids, pb.asks, bb, ba, row, n) : null;
  let max = 0, askSum = 0, bidSum = 0; const all: number[] = [];
  for (let i = 0; i < n; i++) { const a = Lr.asks[i] ?? 0, b = Lr.bids[i] ?? 0; max = Math.max(max, a, b); askSum += a; bidSum += b; all.push(a, b); }
  const med = median(all), share = bidSum + askSum > 0 ? bidSum / (bidSum + askSum) : .5, mid = (bb + ba) / 2;
  // Header (the terminal renders this as HTML above the ladder canvas).
  c.font = `bold 11px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.up; c.beginPath(); c.arc(10, 12, 3.5, 0, 7); c.fill();
  c.fillStyle = p.text; c.fillText('Binance', 19, 12); c.font = `10px ${MONO}`; c.fillStyle = p.muted; c.textAlign = 'right'; c.fillText('DOM', W - 8, 12);
  c.textAlign = 'left'; c.fillStyle = p.muted; c.fillText('Bid ', 8, 29); c.fillStyle = p.up; c.fillText(bb.toFixed(1), 8 + c.measureText('Bid ').width, 29);
  if (W >= 260) { c.textAlign = 'center'; c.fillStyle = p.text; c.fillText(`Mid ${mid.toFixed(1)}`, W / 2, 29); }
  c.textAlign = 'right'; c.fillStyle = p.down; c.fillText(ba.toFixed(1), W - 8, 29); c.fillStyle = p.muted; c.fillText('Ask ', W - 8 - c.measureText(ba.toFixed(1)).width, 29);
  const ib = W - 100; c.fillStyle = alpha(p.down, .7); c.fillRect(8, 43, ib, 6); c.fillStyle = p.up; c.fillRect(8, 43, ib * share, 6);
  c.fillStyle = p.muted; c.textAlign = 'right'; c.fillText(`${Math.round(share * 100)}% / ${100 - Math.round(share * 100)}%`, W - 8, 46);
  c.strokeStyle = p.border; c.beginPath(); c.moveTo(0, head - 4.5); c.lineTo(W, head - 4.5); c.stroke();
  // Ladder: same column layout, bars, walls, best-row outline, flash and middle row as DomLadder.tsx.
  const cols = [0, .33, .67, 1], x = (i: number) => (cols[i] ?? 1) * W, top = head + (h - head - (2 * n + 1) * rowH) / 2, reveal = g * n;
  c.font = `12px ${MONO}`;
  for (let i = 0; i < n; i++) for (const ask of [true, false]) {
    if (i >= reveal) continue;
    const y = ask ? top + (n - 1 - i) * rowH : top + (n + 1 + i) * rowH, v = (ask ? Lr.asks[i] : Lr.bids[i]) ?? 0, color = ask ? p.down : p.up, pr = ask ? (Lr.askStart + i) * row : (Lr.bidStart - i) * row;
    if (Lp && flashes(ask ? Lp.asks[i] : Lp.bids[i], v)) { c.globalAlpha = .22; c.fillStyle = p.text; c.fillRect(0, y, W, rowH - 1); c.globalAlpha = 1; }
    if (v > 0 && max > 0) { c.globalAlpha = .35; c.fillStyle = color; const len = v / max * (ask ? x(3) - x(2) : x(1)); if (ask) c.fillRect(x(3) - len, y, len, rowH - 1); else c.fillRect(0, y, len, rowH - 1); c.globalAlpha = 1; }
    const cy = y + rowH / 2; c.fillStyle = color; c.textAlign = 'center'; c.fillText(pr.toFixed(1), (x(1) + x(2)) / 2, cy);
    c.fillStyle = p.text; if (ask) { c.textAlign = 'right'; c.fillText(compact(v), x(3) - 6, cy); } else { c.textAlign = 'left'; c.fillText(compact(v), 6, cy); }
    if (isWall(v, med, 3)) { c.strokeStyle = p.accent; c.lineWidth = 1.5; c.strokeRect(1, y + 1, W - 2, rowH - 3); c.font = `bold 9px ${MONO}`; c.fillStyle = p.accent; c.textAlign = ask ? 'left' : 'right'; c.fillText('WALL', ask ? x(2) + 3 : x(1) - 3, cy); c.font = `12px ${MONO}`; }
    if (i === 0) { c.strokeStyle = color; c.lineWidth = 2; c.strokeRect(1, y + 1, W - 2, rowH - 3); }
    c.lineWidth = 1;
  }
  const my = top + n * rowH, spread = ba - bb;
  c.globalAlpha = .18; c.fillStyle = p.accent; c.fillRect(0, my, W, rowH); c.globalAlpha = 1;
  c.fillStyle = dir > 0 ? p.up : dir < 0 ? p.down : p.text; c.font = `bold 12px ${MONO}`; c.textAlign = 'left'; c.fillText(`${dir > 0 ? '▲' : dir < 0 ? '▼' : '•'} ${price.toFixed(1)}`, 6, my + rowH / 2);
  c.fillStyle = p.muted; c.font = `11px ${MONO}`; c.textAlign = 'right'; c.fillText(`${spread.toFixed(1)} · ${(spread / mid * 100).toFixed(3)}%`, W - 6, my + rowH / 2);
  c.restore();
}

const draw: Record<ClipKind, (c: C, w: number, h: number, t: number, p: Pal, g: number) => void> = {
  heatmap(c, w, h, t, p, g) {
    c.fillStyle = p.heat; c.fillRect(0, 0, w, h);
    const x1 = w - AXIS, bot = h - TAX, colW = x1 < 420 ? 3 : 4, cols = Math.ceil(x1 / colW), sb = heatSubs(), jm = (j: number) => ((j % HC) + HC) % HC;
    const jNow = Math.floor(t / STEP * CPB), first = jNow - cols + 1, shown = Math.ceil(cols * g);
    let lo = Infinity, hi = -Infinity; for (let j = first; j <= jNow; j++) { const v = sb[jm(j)]!.close; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const mid = (lo + hi) / 2, span = Math.max(hi - lo, mid * .004) + mid * .003;
    const f: F = { x1, top: 0, bot, lo: Math.floor((mid - span / 2) / HB) * HB, hi: Math.ceil((mid + span / 2) / HB) * HB, sp: colW }, rows = Math.round((f.hi - f.lo) / HB);
    const o = offscreen(cols, rows), d = o.img.data, lut = colorLut(), ls = lut.length / 3 - 1;
    for (let ci = 0; ci < cols; ci++) { const col = ci < shown ? heatColumn(jm(first + ci)) : null;
      for (let ri = 0; ri < rows; ri++) { const px = (ri * cols + ci) * 4, v = col ? col.v[Math.round(f.hi / HB) - 1 - ri - col.r0] ?? 0 : 0;
        if (!(v > 0)) { d[px + 3] = 0; continue; } const li = Math.round(scalePos(v, HLO, HHI, 1) * ls) * 3; d[px] = lut[li]!; d[px + 1] = lut[li + 1]!; d[px + 2] = lut[li + 2]!; d[px + 3] = 255; } }
    o.cx.putImageData(o.img, 0, 0); c.imageSmoothingEnabled = false; c.drawImage(o.cv, 0, 0, cols, rows, x1 - cols * colW, 0, cols * colW, bot); c.imageSmoothingEnabled = true;
    const hp = { ...p, grid: alpha(p.heatGrid, .55), muted: p.heatText, border: p.heatGrid, bg: p.heat };
    c.strokeStyle = hp.grid; c.lineWidth = 1; c.beginPath(); const st = priceStep(f); for (let v = Math.ceil(f.lo / st) * st; v <= f.hi; v += st) { const y = Math.round(yOf(f, v)) + .5; c.moveTo(0, y); c.lineTo(x1, y); } c.stroke();
    const cx = (ci: number) => x1 - (cols - ci) * colW + colW / 2;
    // COB ladder: the latest column's depth, price-aligned on the right edge.
    if (shown >= cols) { const col = heatColumn(jm(jNow)); for (let ri = 0; ri < rows; ri++) { const v = col.v[Math.round(f.hi / HB) - 1 - ri - col.r0] ?? 0; if (!(v > 0)) continue; const pos = scalePos(v, HLO, HHI, 1), li = Math.round(pos * ls) * 3; c.fillStyle = `rgb(${lut[li]},${lut[li + 1]},${lut[li + 2]})`; c.globalAlpha = .9; c.fillRect(x1 - 2 - pos * 40, ri * bot / rows, pos * 40, Math.max(1, bot / rows)); } c.globalAlpha = 1; }
    c.strokeStyle = alpha(p.fpText, .9); c.lineWidth = 1.25; c.beginPath(); for (let ci = 0; ci < shown; ci++) { const y = yOf(f, sb[jm(first + ci)]!.close); ci ? c.lineTo(cx(ci), y) : c.moveTo(cx(ci), y); } c.stroke();
    for (let ci = 0; ci < shown; ci++) { const s = sb[jm(first + ci)]!, r = heatBubble(s); if (r > 0) splitBubble(c, cx(ci), yOf(f, s.vwap), r, s.buy / (s.buy + s.sell || 1), p); }
    c.fillStyle = p.heat; c.fillRect(x1, 0, w - x1, h); c.fillRect(0, bot, w, TAX);
    c.strokeStyle = p.heatGrid; c.beginPath(); c.moveTo(x1 + .5, 0); c.lineTo(x1 + .5, bot); c.moveTo(0, bot + .5); c.lineTo(w, bot + .5); c.stroke();
    c.font = `10px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.heatText;
    for (let v = Math.ceil(f.lo / st) * st; v <= f.hi; v += st) { const y = yOf(f, v); if (y > 6 && y < bot - 6) c.fillText(v.toFixed(1), x1 + 6, y); }
    c.textAlign = 'center'; const every = Math.max(1, Math.round(110 / colW / CPB)) * CPB; for (let j = first; j <= jNow; j++) { if (((j % every) + every) % every) continue; const x = cx(j - first); if (x > 30 && x < x1 - 30) c.fillText(hms(T0 + j * 7500), x, bot + TAX / 2 + 1); }
    if (shown >= cols) { const now = sb[jm(jNow)]!.close, prev = sb[jm(jNow - CPB)]!.close, col = now >= prev ? p.up : p.down, y = yOf(f, now); c.fillStyle = col; c.fillRect(x1 + 1, y - 8, w - x1 - 1, 16); c.fillStyle = p.heat; c.font = `bold 10px ${MONO}`; c.textAlign = 'left'; c.fillText(now.toFixed(1), x1 + 6, y); }
  },
  footprint(c, w, h, t, p, g) {
    const x1 = w - AXIS, n = Math.max(4, Math.min(10, Math.floor(x1 / 74))), { lastK, fp } = formingP(t), bs = windowAt(t, n), ty = h - TAX, f = fit(bs, x1, 10, ty - 34, .03);
    grid(c, f, p, bs); fpGroup = clusterRowTicks(TICK, (f.bot - f.top) / (f.hi - f.lo), fpGroup);
    const shown = g * n, bars = [];
    for (let i = 0; i < Math.min(n, Math.ceil(shown)); i++) { const k = lastK - (n - 1) + i, fill = Math.min(i === n - 1 ? fp : 1, shown - i), b = barAt(k, fill);
      bars.push({ time: b.time / 1000, open: b.open, high: b.high, low: b.low, close: b.close, fp: footprintCandle(k, fpGroup, fill) }); }
    const prim = new FootprintPrimitive(stageOf(f, bars, ty), { ...FOOTPRINT_DEFAULT, unit: 'coin' }, { up: p.up, down: p.down, unsplit: p.unsplit, poc: p.poc, muted: p.muted, labelText: p.bg, clusterText: p.fpText, clusterOutline: p.fpOutline, textShadow: p.shadow }, false);
    prim.bars = bars; c.save(); c.beginPath(); c.rect(0, 0, x1, ty); c.clip(); paint(prim, c, x1, ty); c.restore();
    axes(c, f, w, ty, bs, p, { last: shown >= n ? bs[n - 1] : null, timer: fp });
  },
  dom(c, w, h, t, p, g) {
    const W = Math.round(Math.min(300, Math.max(210, w * .46))), cw = w - W, x1 = cw - AXIS, { fp } = formingP(t), bs = windowAt(t, 26), ty = h - TAX, f = fit(bs, x1, 8, ty - 8);
    grid(c, f, p, bs); drawCandles(c, f, bs, p, Math.ceil(g * bs.length)); axes(c, f, cw, ty, bs, p, { last: bs[bs.length - 1], timer: fp });
    const last = bs[bs.length - 1]!, before = barAt(formingP(t - .5).lastK, formingP(t - .5).fp);
    domPanel(c, cw, W, h, t, p, g, last.close, Math.sign(last.close - before.close));
  },
  cvd(c, w, h, t, p, g) {
    const x1 = w - AXIS, bs = windowAt(t), { fp } = formingP(t), ty = h - TAX, sep = Math.round(ty * .7), f = fit(bs, x1, 8, sep - 6), n = bs.length, shown = Math.max(1, Math.ceil(g * n));
    grid(c, f, p, bs); drawCandles(c, f, bs, p, shown);
    let acc = 0; const pts = bs.map(b => (acc += (2 * b.takerBuy - b.volume) * b.close));
    const mn = Math.min(0, ...pts), mx = Math.max(0, ...pts), pad = (mx - mn || 1) * .14, gF: F = { x1, top: sep + 8, bot: ty - 6, lo: mn - pad, hi: mx + pad, sp: f.sp }, z = yOf(gF, 0);
    c.strokeStyle = p.border; c.beginPath(); c.moveTo(0, sep + .5); c.lineTo(w, sep + .5); c.stroke();
    c.strokeStyle = alpha(p.muted, .7); c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, Math.round(z) + .5); c.lineTo(x1, Math.round(z) + .5); c.stroke(); c.setLineDash([]);
    const path = () => { c.beginPath(); for (let i = 0; i < shown; i++) { const x = xOf(gF, i), y = yOf(gF, pts[i]!); if (i) c.lineTo(x, y); else c.moveTo(x, y); } };
    for (const up of [true, false]) { // Baseline series look: green above zero, red below, gradient fill toward zero
      c.save(); c.beginPath(); if (up) c.rect(0, gF.top - 6, x1, z - gF.top + 6); else c.rect(0, z, x1, gF.bot - z + 6); c.clip();
      const col = up ? p.up : p.down, gr = c.createLinearGradient(0, up ? gF.top : gF.bot, 0, z); gr.addColorStop(0, alpha(col, .32)); gr.addColorStop(1, alpha(col, 0));
      path(); c.lineTo(xOf(gF, shown - 1), z); c.lineTo(xOf(gF, 0), z); c.closePath(); c.fillStyle = gr; c.fill(); path(); c.strokeStyle = col; c.lineWidth = 1.25; c.stroke(); c.restore(); }
    c.font = `10px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.muted;
    for (const v of [mx, 0, mn]) { const y = yOf(gF, v); if (v === 0 || Math.abs(y - z) > 14) c.fillText(compact(v) || '0', x1 + 6, y); }
    const cur = pts[shown - 1]!, cy = yOf(gF, cur); if (shown >= n) { c.fillStyle = cur >= 0 ? p.up : p.down; c.fillRect(x1 + 1, cy - 8, w - x1 - 1, 16); c.fillStyle = p.bg; c.font = `bold 10px ${MONO}`; c.fillText(compact(cur), x1 + 6, cy); }
    label(c, p, 'CVD · Daily UTC · USDT', 6, gF.top + 6);
    axes(c, f, w, ty, bs, p, { last: shown >= n ? bs[n - 1] : null, timer: fp });
  },
  profile(c, w, h, t, p, g) {
    const x1 = w - AXIS, bs = windowAt(t), { fp } = formingP(t), ty = h - TAX, f = fit(bs, x1, 8, ty - 8);
    grid(c, f, p, bs); drawCandles(c, f, bs, p);
    const res = buildProfile(bs.map(b => ({ time: b.time, low: b.low, high: b.high, volume: b.volume, buy: b.takerBuy })), [], f.lo, f.hi, TICK, PROFILE_DEFAULT, bs[0]!.time, bs[bs.length - 1]!.time);
    const prim = new ProfilePrimitive(stageOf(f, stageBars(bs), ty), PROFILE_DEFAULT, { up: p.up, down: p.down, unsplit: p.unsplit, poc: p.poc, muted: p.muted, labelText: p.bg, valueArea: p.va }, false);
    prim.rows = res.rows; prim.split = res.split;
    c.save(); c.beginPath(); c.rect(0, 0, x1, ty); c.clip(); c.translate(x1, 0); c.scale(Math.max(.001, g), 1); c.translate(-x1, 0); paint(prim, c, x1, ty); c.restore();
    for (const [pr, col, dash, name] of [[res.poc, p.poc, [] as number[], 'POC'], [res.vah, p.va, [4, 3], 'VAH'], [res.val, p.va, [4, 3], 'VAL']] as const) {
      const y = Math.round(yOf(f, pr)) + .5; c.globalAlpha = name === 'POC' ? 1 : .75; c.strokeStyle = col; c.lineWidth = 1; c.setLineDash([...dash]); c.beginPath(); c.moveTo(x1 - x1 * g, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
      if (g >= 1) { c.fillStyle = col; c.fillRect(x1 + 1, y - 7, w - x1 - 1, 14); c.fillStyle = p.bg; c.font = `bold 9px ${MONO}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(name, x1 + 5, y); }
    }
    axes(c, f, w, ty, bs, p, { last: bs[bs.length - 1], timer: fp });
    label(c, p, `${RANGE_LABEL.Visible} · row ${res.step.toFixed(1)}`, 6, 12);
  },
  whales(c, w, h, t, p, g) {
    const fw = Math.max(150, Math.round(w * .34)), cw = w - fw, x1 = cw - AXIS, bs = windowAt(t, 30), { lastK, fp } = formingP(t), ty = h - TAX, f = fit(bs, x1, 10, ty - 10), shown = Math.ceil(g * bs.length);
    grid(c, f, p, bs); drawCandles(c, f, bs, p, shown);
    const ev = whaleEvents(bs, lastK, fp, shown), prim = new WhalePrimitive(stageOf(f, stageBars(bs, shown), ty), 1, { ...WHALE_DEFAULT, mode: 'Fixed', value: WHALE_MIN }, { up: p.up, down: p.down, outline: p.fpText, text: p.fpText });
    prim.events = ev; c.save(); c.beginPath(); c.rect(0, 0, x1, ty); c.clip(); paint(prim, c, x1, ty); c.restore();
    axes(c, f, cw, ty, bs, p, { last: shown >= bs.length ? bs[bs.length - 1] : null, timer: fp });
    c.fillStyle = p.bg; c.fillRect(cw, 0, fw, h); c.strokeStyle = p.border; c.beginPath(); c.moveTo(cw + .5, 0); c.lineTo(cw + .5, h); c.moveTo(cw, 24.5); c.lineTo(w, 24.5); c.stroke();
    c.font = `bold 11px ${MONO}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = p.text; c.fillText(`Whale feed · ${ev.length}`, cw + 8, 12); c.font = `10px ${MONO}`; c.fillStyle = p.muted; c.textAlign = 'right'; c.fillText(`≥ ${whaleLabel(WHALE_MIN)}`, w - 8, 12);
    const rowH = 19, fresh = ev[0], age = fresh ? (t - ((fresh.time - T0) / 60000) * STEP) / .35 : 1;
    ev.slice(0, Math.floor((h - 30) / rowH)).forEach((e, j) => { const slide = j === 0 ? (1 - Math.min(1, Math.max(0, age))) * rowH : 0, y = 36 + j * rowH - slide, big = e.notional >= WHALE_MIN * 3;
      c.globalAlpha = j === 0 ? Math.min(1, Math.max(.2, age)) : 1;
      if (big) { c.fillStyle = alpha(p.gold, .12); c.fillRect(cw + 2, y - rowH / 2 + 1, fw - 4, rowH - 2); }
      c.font = `10px ${MONO}`; c.fillStyle = p.muted; c.textAlign = 'left'; c.fillText(hms(e.time), cw + 7, y);
      c.fillStyle = e.side === 'Buy' ? p.up : p.down; c.fillText(e.side, cw + 7 + fw * .4, y);
      c.fillStyle = big ? p.gold : p.text; c.textAlign = 'right'; c.fillText(whaleLabel(e.notional), w - 7, y); c.globalAlpha = 1; });
  },
  liquidations(c, w, h, t, p, g) {
    const x1 = w - AXIS, bs = windowAt(t), { fp } = formingP(t), ty = h - TAX, f = fit(bs, x1, 14, ty - 10), shown = Math.ceil(g * bs.length);
    grid(c, f, p, bs); drawCandles(c, f, bs, p, shown);
    const bubbles: LiqBubble[] = [];
    bs.forEach((b, i) => { if (i >= shown || i === bs.length - 1) return; const k = kOf(b), mv = (b.close - b.open) / b.open / 0.0009; if (Math.abs(mv) < 1.3 || hash(mod(k), 5) < .35) return;
      const long = mv < 0, q = hash(mod(k), 7), notional = 8e3 + 7e4 * Math.min(1, (Math.abs(mv) - 1.3) / 2.4) * (.4 + q), price = long ? b.low + (b.close - b.low) * q * .5 : b.high - (b.high - b.close) * q * .5;
      bubbles.push({ id: `l${k}`, time: b.time + 30000, lastTime: b.time + 30000, side: long ? 'Sell' : 'Buy', price, lastPrice: price, notional, quantity: notional / price, count: 1, liq: long ? 'long' : 'short' }); });
    const prim = new LiquidationPrimitive(stageOf(f, stageBars(bs, shown), ty), 1, { up: p.up, down: p.down, outline: p.fpText, text: p.fpText });
    prim.bubbles = bubbles; c.save(); c.beginPath(); c.rect(0, 0, x1, ty); c.clip(); paint(prim, c, x1, ty); c.restore();
    axes(c, f, w, ty, bs, p, { last: shown >= bs.length ? bs[bs.length - 1] : null, timer: fp });
    c.font = `10px ${MONO}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.down; c.fillText('●', 6, 9); c.fillStyle = p.muted; c.fillText('Longs liquidated', 16, 9); c.fillStyle = p.up; c.fillText('●', 122, 9); c.fillStyle = p.muted; c.fillText('Shorts liquidated', 132, 9);
  },
  pressure(c, w, h, t, p, g) {
    const bs = windowAt(t), sh = Math.max(22, h * .12), cw = (w - AXIS) / bs.length, shown = Math.ceil(g * bs.length);
    const sc = bs.map(b => { const r = b.high - b.low || 1; return .4 * (b.close - b.open) / r + .35 * ((b.close - b.low) / r * 2 - 1) + .25 * deltaRatio(b); });
    const ctl = sc.slice(-20).reduce((a, z) => a + z, 0) / 20, att = sc[sc.length - 1]!;
    const strip = (y: number, name: string, txt: string, v: number) => { const col = v >= 0 ? p.up : p.down; c.fillStyle = alpha(col, .12); c.fillRect(0, y, w, sh); c.font = `bold ${Math.min(11, sh * .42)}px system-ui`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = p.muted; c.fillText(name, 8, y + sh / 2); c.fillStyle = col; c.fillText(txt, 74, y + sh / 2); const m = Math.min(1, Math.abs(v) * 2) * w * .18 * g; c.fillStyle = alpha(p.muted, .22); c.fillRect(w - 8 - w * .18, y + sh * .42, w * .18, sh * .16); c.fillStyle = col; c.fillRect(w - 8 - m, y + sh * .42, m, sh * .16); };
    strip(0, 'CONTROL', ctl >= 0 ? 'Buyers are in control' : 'Sellers are in control', ctl);
    strip(h - sh, 'ATTACK', Math.abs(att) < .25 ? 'No one is attacking' : att > 0 ? 'Buyers are attacking' : 'Sellers are attacking', att);
    const p1 = { top: sh + 8, bot: h / 2 - 2 }, p2 = { top: h / 2 + 4, bot: h - sh - 8 };
    let acc = 0; const cum = sc.map(v => (acc += v)); const mn = Math.min(0, ...cum), mx = Math.max(0, ...cum), yc = (v: number) => p1.bot - (v - mn) / (mx - mn || 1) * (p1.bot - p1.top);
    c.strokeStyle = alpha(p.muted, .5); c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, yc(0)); c.lineTo(w - AXIS, yc(0)); c.stroke(); c.setLineDash([]);
    c.lineWidth = 1.25; c.strokeStyle = p.gold; c.beginPath(); cum.slice(0, shown).forEach((v, i) => i ? c.lineTo((i + .5) * cw, yc(v)) : c.moveTo(cw / 2, yc(v))); c.stroke();
    const m2 = (p2.top + p2.bot) / 2; c.strokeStyle = p.grid; c.lineWidth = 1; c.beginPath(); c.moveTo(0, m2); c.lineTo(w - AXIS, m2); c.stroke();
    bs.slice(0, shown).forEach((b, i) => { const up = b.takerBuy / VMAX * 1.6, dn = (b.volume - b.takerBuy) / VMAX * 1.6, bw = Math.max(1, cw * .5); c.fillStyle = alpha(p.up, .7); c.fillRect(i * cw + (cw - bw) / 2, m2, bw, -Math.min(1, up) * (m2 - p2.top)); c.fillStyle = alpha(p.down, .7); c.fillRect(i * cw + (cw - bw) / 2, m2, bw, Math.min(1, dn) * (p2.bot - m2)); });
    c.strokeStyle = p.border; c.beginPath(); c.moveTo(w - AXIS + .5, sh); c.lineTo(w - AXIS + .5, h - sh); c.stroke();
    label(c, p, 'Pressure', 6, p1.top + 6); label(c, p, 'Up / Down', 6, p2.top + 6);
  },
  radar(c, w, h, t, p, g) {
    const x1 = w - AXIS, bs = windowAt(t), { lastK, fp } = formingP(t), ty = h - TAX, f = fit(bs, x1, 18, ty - 18), shown = Math.ceil(g * bs.length), { setups, pats } = radarMarks();
    grid(c, f, p, bs); drawCandles(c, f, bs, p, shown);
    c.font = 'bold 9px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    bs.forEach((b, i) => { const k = lastK - (bs.length - 1) + i; if (k === lastK || i >= shown) return; const x = xOf(f, i), s = setups.get(mod(k)), pt = pats.get(mod(k));
      if (s) { const buy = s.side === 'buy', col = buy ? p.up : p.down, y = buy ? yOf(f, b.low) + 9 : yOf(f, b.high) - 9; c.fillStyle = col; c.beginPath(); if (buy) { c.moveTo(x, y - 5); c.lineTo(x - 5, y + 3); c.lineTo(x + 5, y + 3); } else { c.moveTo(x, y + 5); c.lineTo(x - 5, y - 3); c.lineTo(x + 5, y - 3); } c.fill(); c.fillText('A', x, buy ? y + 10 : y - 10);
        const x2 = Math.min(x1, x + f.sp * 6); if (k >= lastK - 10) for (const [pr, cl] of [[s.target, buy ? p.up : p.down], [s.stop, buy ? p.down : p.up], [s.entry, p.muted]] as const) { c.strokeStyle = alpha(cl, .7); c.lineWidth = 1; c.setLineDash([3, 2]); c.beginPath(); c.moveTo(x, yOf(f, pr)); c.lineTo(x2, yOf(f, pr)); c.stroke(); c.setLineDash([]); } }
      else if (pt && (pt.label === 'Setup' || mod(k) % 2 === 0)) { const buy = pt.side === 1, y = buy ? yOf(f, b.low) + 8 : yOf(f, b.high) - 8, col = pt.label === 'Setup' ? (buy ? p.up : p.down) : p.gold; c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.stroke(); c.fillStyle = col; c.fillText(pt.label, x, buy ? y + 9 : y - 9); } });
    axes(c, f, w, ty, bs, p, { last: shown >= bs.length ? bs[bs.length - 1] : null, timer: fp });
  },
};
export function drawClip(kind: ClipKind, c: C, w: number, h: number, t: number, p: Pal, intro = Infinity) {
  c.clearRect(0, 0, w, h); c.fillStyle = p.bg; c.fillRect(0, 0, w, h); c.save(); draw[kind](c, w, h, ((t % LOOP) + LOOP) % LOOP, p, ease(intro / INTRO)); c.restore();
}
// Only the most-visible clip runs. Pure so it can be tested.
export function pickActive(vis: Map<string, number>, min = .35): string | null {
  let id: string | null = null, best = min; for (const [k, v] of vis) if (v >= best) { best = v; id = k; } return id;
}
