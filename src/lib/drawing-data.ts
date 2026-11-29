// Browser-safe drawing rules: models, time/logical conversion, magnet snap, stats, history and storage.
// Drawings are anchored to { time (unix seconds), price } only; pixels are derived on every draw.
export type DrawKind =
  | 'trend' | 'ray' | 'xline' | 'hray' | 'hline' | 'vline' | 'channel'
  | 'rect' | 'circle' | 'path' | 'brush'
  | 'fib' | 'fibext'
  | 'text' | 'note' | 'arrow' | 'callout'
  | 'long' | 'short' | 'prange' | 'drange';
export type ToolId = 'cursor' | 'dot' | 'arrowcur' | 'eraser' | 'measure' | 'zoom' | DrawKind;
export type Pt = { t: number; p: number };
export type LineDash = 'solid' | 'dash' | 'dot';
export type Drawing = { id: string; kind: DrawKind; a: Pt; b?: Pt; c?: Pt; pts?: Pt[]; color: string; text?: string; width?: number; dash?: LineDash; locked?: boolean; levels?: number[] };
export type MagnetMode = 'off' | 'weak' | 'strong';
export type DrawPrefs = { magnet: MagnetMode; hidden: boolean; locked: boolean; keep: boolean; favs: ToolId[]; favPos: { x: number; y: number } | null; groupSel: Record<string, ToolId> };
export type Bar4 = { open: number; high: number; low: number; close: number };

export const DRAW_KINDS: readonly DrawKind[] = ['trend', 'ray', 'xline', 'hray', 'hline', 'vline', 'channel', 'rect', 'circle', 'path', 'brush', 'fib', 'fibext', 'text', 'note', 'arrow', 'callout', 'long', 'short', 'prange', 'drange'];
export const ONE_POINT: readonly DrawKind[] = ['hray', 'hline', 'vline', 'text', 'note', 'callout'];
export const THREE_POINT: readonly DrawKind[] = ['channel', 'fibext'];
export const MULTI_POINT: readonly DrawKind[] = ['path', 'brush'];
export const TEXT_KINDS: readonly DrawKind[] = ['text', 'note', 'callout'];
export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.618, 2.618] as const;
export const DRAW_COLORS = ['#2962FF', '#F5C518', '#22C55E', '#EF4444', '#E5E7EB', '#A855F7', '#06B6D4', '#F97316'] as const;
export const DRAW_WIDTHS = [1, 2, 3, 4] as const;
export const DEFAULT_PREFS: DrawPrefs = { magnet: 'off', hidden: false, locked: false, keep: false, favs: [], favPos: null, groupSel: {} };
/** Alt+<key> shortcuts, matched on KeyboardEvent.code so they work on every keyboard layout. */
export const SHORTCUTS: Record<string, ToolId> = { KeyT: 'trend', KeyH: 'hline', KeyJ: 'hray', KeyV: 'vline', KeyF: 'fib' };
export const HISTORY_CAP = 100;

/** Fractional logical index of a time; times outside the loaded bars extrapolate by the bar step. */
export function timeToLogical(times: readonly number[], t: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  const first = times[0]!, last = times[n - 1]!;
  if (t <= first) return (t - first) / step;
  if (t >= last) return n - 1 + (t - last) / step;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid]! <= t) lo = mid; else hi = mid; }
  const a = times[lo]!, b = times[hi]!;
  return lo + (b === a ? 0 : (t - a) / (b - a));
}

export function logicalToTime(times: readonly number[], l: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  const first = times[0]!, last = times[n - 1]!;
  if (l <= 0) return first + l * step;
  if (l >= n - 1) return last + (l - (n - 1)) * step;
  const lo = Math.floor(l), a = times[lo]!, b = times[lo + 1] ?? a;
  return a + (l - lo) * (b - a);
}

/** Magnet: the nearest of the bar's open, high, low and close. */
export function snapPrice(bar: Bar4 | undefined, price: number): number {
  if (!bar) return price;
  let best = price, dist = Infinity;
  for (const v of [bar.open, bar.high, bar.low, bar.close]) { const d = Math.abs(v - price); if (d < dist) { dist = d; best = v; } }
  return best;
}

/** Strong always snaps to OHLC; weak snaps only when the nearest OHLC is within `tol` (price units); off never snaps. */
export function magnetSnap(mode: MagnetMode, bar: Bar4 | undefined, price: number, tol: number): number {
  if (mode === 'off' || !bar) return price;
  const snapped = snapPrice(bar, price);
  return mode === 'strong' || Math.abs(snapped - price) <= tol ? snapped : price;
}
export const nextMagnet = (m: MagnetMode): MagnetMode => m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off';

export function measureStats(a: Pt, b: Pt, minutes: number) {
  const delta = b.p - a.p;
  return { delta, pct: a.p ? (delta / a.p) * 100 : 0, bars: Math.round((b.t - a.t) / (minutes * 60)), seconds: b.t - a.t };
}

export function fmtDuration(seconds: number) {
  const s = Math.abs(seconds), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.round((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

/** Long/short position: entry a.p, target b.p, stop c.p. */
export function riskReward(entry: number, target: number, stop: number) {
  const reward = Math.abs(target - entry), risk = Math.abs(entry - stop);
  return { reward, risk, ratio: risk ? reward / risk : 0, targetPct: entry ? ((target - entry) / entry) * 100 : 0, stopPct: entry ? ((stop - entry) / entry) * 100 : 0 };
}

/** New positions start at 2:1 — the stop sits half the target distance on the losing side. */
export function defaultPosition(kind: 'long' | 'short', entry: number, dragged: number) {
  const dist = Math.abs(dragged - entry) || Math.abs(entry) * 0.005;
  return kind === 'long' ? { target: entry + dist, stop: entry - dist / 2 } : { target: entry - dist, stop: entry + dist / 2 };
}

export function fibPrice(a: Pt, b: Pt, level: number) { return b.p + (a.p - b.p) * level; }
/** Trend-based extension: levels project the a→b move from the third point c. */
export function fibExtPrice(a: Pt, b: Pt, c: Pt, level: number) { return c.p + (b.p - a.p) * level; }

/** Parse a user list like "0, 0.5, 0.618, 1.618" into sorted unique finite levels (max 12). */
export function parseLevels(text: string): number[] {
  const out = [...new Set(text.split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n) && n >= -5 && n <= 10))].sort((x, y) => x - y);
  return out.slice(0, 12);
}

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - (x1 + k * dx), py - (y1 + k * dy));
}

/** Extend the line through (x1,y1)-(x2,y2) to x = 0 (left) and/or x = width (right). */
export function extendLine(x1: number, y1: number, x2: number, y2: number, width: number, left: boolean, right: boolean): [number, number, number, number] {
  if (x1 === x2) return [x1, y1, x2, y2];
  const k = (y2 - y1) / (x2 - x1), [lx, ly, rx, ry] = x1 <= x2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
  return [left ? 0 : lx, left ? ly - k * lx : ly, right ? width : rx, right ? ry + k * (width - rx) : ry];
}

export function shiftPoint(times: readonly number[], step: number, pt: Pt, dl: number, dp: number): Pt {
  return { t: logicalToTime(times, timeToLogical(times, pt.t, step) + dl, step), p: pt.p + dp };
}

/** Copy of a drawing moved `dt` seconds later, with a new id and unlocked. */
export function cloneDrawing(d: Drawing, dt: number, id: string): Drawing {
  const mv = (p: Pt): Pt => ({ t: p.t + dt, p: p.p });
  const { locked: _l, ...rest } = d;
  return { ...rest, id, a: mv(d.a), ...(d.b ? { b: mv(d.b) } : {}), ...(d.c ? { c: mv(d.c) } : {}), ...(d.pts ? { pts: d.pts.map(mv) } : {}) };
}

/** Undo/redo stacks of whole drawing lists, capped so memory stays small. */
export class DrawHistory {
  past: Drawing[][] = [];
  future: Drawing[][] = [];
  constructor(private cap = HISTORY_CAP) {}
  record(prev: Drawing[]) { this.past.push(prev); if (this.past.length > this.cap) this.past.shift(); this.future = []; }
  undo(current: Drawing[]): Drawing[] | null { const prev = this.past.pop(); if (!prev) return null; this.future.push(current); return prev; }
  redo(current: Drawing[]): Drawing[] | null { const next = this.future.pop(); if (!next) return null; this.past.push(current); return next; }
  clear() { this.past = []; this.future = []; }
}

const isPt = (v: unknown): v is Pt => typeof v === 'object' && v !== null && Number.isFinite((v as Pt).t) && Number.isFinite((v as Pt).p);
export function validDrawing(v: unknown): v is Drawing {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Drawing;
  if (typeof d.id !== 'string' || !DRAW_KINDS.includes(d.kind) || !isPt(d.a) || typeof d.color !== 'string') return false;
  if (MULTI_POINT.includes(d.kind)) return Array.isArray(d.pts) && d.pts.length >= 2 && d.pts.every(isPt);
  if (!ONE_POINT.includes(d.kind) && !isPt(d.b)) return false;
  if ((d.kind === 'long' || d.kind === 'short' || THREE_POINT.includes(d.kind)) && !isPt(d.c)) return false;
  return true;
}

export const drawingsKey = (symbol: string) => `depthlens-drawings-${symbol}`;
const PREFS_KEY = 'depthlens-drawing-prefs';
export function loadDrawings(symbol: string): Drawing[] {
  try { const raw = localStorage.getItem(drawingsKey(symbol)); const list: unknown = raw ? JSON.parse(raw) : []; return Array.isArray(list) ? list.filter(validDrawing) : []; } catch { return []; }
}
export function saveDrawings(symbol: string, list: Drawing[]) {
  try { if (list.length) localStorage.setItem(drawingsKey(symbol), JSON.stringify(list)); else localStorage.removeItem(drawingsKey(symbol)); } catch { /* storage full or blocked */ }
}
const TOOL_IDS: readonly string[] = ['cursor', 'dot', 'arrowcur', 'eraser', 'measure', 'zoom', ...DRAW_KINDS];
/** Older saves stored magnet as a boolean; true maps to strong. */
export function parsePrefs(v: Partial<Record<keyof DrawPrefs, unknown>>): DrawPrefs {
  const magnet: MagnetMode = v.magnet === true || v.magnet === 'strong' ? 'strong' : v.magnet === 'weak' ? 'weak' : 'off';
  const favs = Array.isArray(v.favs) ? v.favs.filter((f): f is ToolId => typeof f === 'string' && TOOL_IDS.includes(f)) : [];
  const fp = v.favPos as { x?: unknown; y?: unknown } | null | undefined;
  const favPos = fp && Number.isFinite(fp.x) && Number.isFinite(fp.y) ? { x: Number(fp.x), y: Number(fp.y) } : null;
  const groupSel: Record<string, ToolId> = {};
  if (v.groupSel && typeof v.groupSel === 'object') for (const [k, t] of Object.entries(v.groupSel)) if (typeof t === 'string' && TOOL_IDS.includes(t)) groupSel[k] = t as ToolId;
  return { magnet, hidden: v.hidden === true, locked: v.locked === true, keep: v.keep === true, favs, favPos, groupSel };
}
export function loadPrefs(): DrawPrefs {
  try { const raw = localStorage.getItem(PREFS_KEY); return parsePrefs(raw ? JSON.parse(raw) as Partial<Record<keyof DrawPrefs, unknown>> : {}); } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(p: DrawPrefs) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ } }
