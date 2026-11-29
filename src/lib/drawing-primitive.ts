import type { Coordinate, ISeriesPrimitive, IPrimitivePaneView, ISeriesPrimitiveAxisView, Logical, Time } from 'lightweight-charts';
import type { OverlayChart, OverlayProbe, OverlaySample, Palette } from './chart-overlays';
import { formatPrice, type PriceSpec } from './market-data';
import { FIB_EXT_LEVELS, FIB_LEVELS, distToSegment, extendLine, fibExtPrice, fibPrice, fmtDuration, logicalToTime, magnetSnap, measureStats, riskReward, timeToLogical, type Bar4, type Drawing, type MagnetMode, type Pt } from './drawing-data';

export type Handle = 'a' | 'b' | 'c' | 'body' | `p${number}`;
export type Hit = { id: string; handle: Handle };
type Ctx = CanvasRenderingContext2D;
type HandlePos = [Handle, number | null, number | null];

const textOn = (hex: string) => { const n = parseInt(hex.slice(1), 16); const l = ((n >> 16) & 255) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114; return l > 150 ? '#000000' : '#FFFFFF'; };
const alpha = (color: string, a: number) => {
  if (color.startsWith('#') && color.length === 7) { const n = parseInt(color.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }
  return color.replace('rgb(', 'rgba(').replace(')', `,${a})`);
};
const dashOf = (d: Drawing, w: number) => d.dash === 'dash' ? [6 * Math.max(1, w / 1.5), 4 * Math.max(1, w / 1.5)] : d.dash === 'dot' ? [w, w * 2] : [];

// Every point is time/price; coordinates are recomputed inside each draw and hit test, so zoom/pan never drifts.
export class DrawingPrimitive implements ISeriesPrimitive<Time>, OverlayProbe {
  drawings: Drawing[] = [];
  draft: Drawing | null = null;
  measure: { a: Pt; b: Pt } | null = null;
  zoomBox: { a: Pt; b: Pt } | null = null;
  selected: string | null = null;
  hidden = false;
  private request = () => {};
  private lastDraw: OverlaySample[] = [];
  private cache: { len: number; last: number; times: number[] } = { len: -1, last: NaN, times: [] };
  constructor(private api: OverlayChart, public minutes: number, private spec: PriceSpec, private colors: Palette, private mobile: boolean) {}
  attached({ requestUpdate }: Parameters<NonNullable<ISeriesPrimitive<Time>['attached']>>[0]) { this.request = requestUpdate; }
  detached() { this.request = () => {}; }
  pause() {}
  samples = () => this.lastDraw;
  update() { this.request(); }
  get step() { return this.minutes * 60; }

  times(): number[] {
    const data = this.api.series.data(), last = data.length ? Number(data[data.length - 1]!.time) : NaN;
    if (data.length !== this.cache.len || last !== this.cache.last) this.cache = { len: data.length, last, times: data.map(d => Number(d.time)) };
    return this.cache.times;
  }
  x(t: number) { return this.api.chart.timeScale().logicalToCoordinate(timeToLogical(this.times(), t, this.step) as Logical); }
  y(p: number) { return this.api.series.priceToCoordinate(p); }
  logicalAt(x: number) { const l = this.api.chart.timeScale().coordinateToLogical(x as Coordinate); return l === null ? null : Number(l); }
  priceAt(y: number) { const p = this.api.series.coordinateToPrice(y as Coordinate); return p === null ? null : Number(p); }
  /** Price of the a→b line at time t (interpolated on bar indexes, so it matches what is drawn). */
  priceOnLine(a: Pt, b: Pt, t: number) {
    const times = this.times(), la = timeToLogical(times, a.t, this.step), lb = timeToLogical(times, b.t, this.step), l = timeToLogical(times, t, this.step);
    return la === lb ? a.p : a.p + (b.p - a.p) * (l - la) / (lb - la);
  }
  /** Pointer → anchor. Time snaps to the bar under the pointer (free when `free`); magnet snaps price to that bar's OHLC. */
  toPoint(x: number, y: number, magnet: MagnetMode, free = false): Pt | null {
    const l = this.logicalAt(x), price = this.priceAt(y);
    if (l === null || price === null) return null;
    const idx = Math.round(l), data = this.api.series.data(), bar = data[idx];
    const tol = Math.abs((this.priceAt(y + 10) ?? price) - price);
    const p = bar && 'open' in bar ? magnetSnap(magnet, bar as Bar4, price, tol) : price;
    return { t: logicalToTime(this.times(), free ? l : idx, this.step), p };
  }
  fmt(p: number) { return formatPrice(p, this.spec); }
  private w() { return this.api.chart.timeScale().width(); }

  handles(d: Drawing): HandlePos[] {
    if (d.kind === 'brush') return [];
    if (d.kind === 'path') return (d.pts ?? []).map((p, i) => [`p${i}`, this.x(p.t), this.y(p.p)] as HandlePos);
    if (d.kind === 'hline' || d.kind === 'hray' || d.kind === 'text' || d.kind === 'note' || d.kind === 'callout' || d.kind === 'vline') {
      let x: number | null = this.x(d.a.t), y: number | null = this.y(d.a.p);
      if (d.kind === 'hline' && x !== null) x = Math.max(12, Math.min(this.w() - 12, x));
      if (d.kind === 'vline') y = 14;
      return [['a', x, y]];
    }
    const out: HandlePos[] = [['a', this.x(d.a.t), this.y(d.a.p)]];
    if (d.b) out.push(['b', this.x(d.b.t), this.y(d.b.p)]);
    if (d.c) {
      if (d.kind === 'long' || d.kind === 'short') { if (d.b) out.push(['c', this.x(d.b.t), this.y(d.c.p)]); }
      else if (d.kind === 'channel') out.push(['c', this.x(d.a.t), this.y(d.c.p)]);
      else out.push(['c', this.x(d.c.t), this.y(d.c.p)]);
    }
    return out;
  }

  /** Bounding box of a drawing in pixels, for placing its floating bar. */
  bounds(d: Drawing) {
    const pts = this.handles(d).filter(h => h[1] !== null && h[2] !== null) as [Handle, number, number][];
    const xs: number[] = [], ys: number[] = [];
    for (const p of pts) { xs.push(p[1]); ys.push(p[2]); }
    if (d.kind === 'brush') for (const p of d.pts ?? []) { const x = this.x(p.t), y = this.y(p.p); if (x !== null && y !== null) { xs.push(x); ys.push(y); } }
    if (!xs.length) return null;
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  private polyHit(pts: Pt[] | undefined, px: number, py: number, tol: number) {
    if (!pts) return false;
    for (let i = 1; i < pts.length; i++) {
      const x1 = this.x(pts[i - 1]!.t), y1 = this.y(pts[i - 1]!.p), x2 = this.x(pts[i]!.t), y2 = this.y(pts[i]!.p);
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null && distToSegment(px, py, x1, y1, x2, y2) <= tol) return true;
    }
    return false;
  }

  hit(px: number, py: number): Hit | null {
    if (this.hidden) return null;
    const tol = this.mobile ? 12 : 6, width = this.w();
    const ordered = [...this.drawings].reverse();
    const sel = ordered.find(d => d.id === this.selected);
    if (sel) for (const [h, x, y] of this.handles(sel)) if (x !== null && y !== null && Math.hypot(px - x, py - y) <= tol + 2) return { id: sel.id, handle: h };
    for (const d of ordered) {
      const xa = this.x(d.a.t), ya = this.y(d.a.p);
      if (xa === null || ya === null) continue;
      const xb = d.b ? this.x(d.b.t) : null, yb = d.b ? this.y(d.b.p) : null;
      const two = xb !== null && yb !== null;
      const inBox = () => two && px >= Math.min(xa, xb) - tol && px <= Math.max(xa, xb) + tol && py >= Math.min(ya, yb) - tol && py <= Math.max(ya, yb) + tol;
      let hit = false;
      switch (d.kind) {
        case 'hline': hit = Math.abs(py - ya) <= tol; break;
        case 'vline': hit = Math.abs(px - xa) <= tol; break;
        case 'hray': hit = px >= xa - tol && px <= width && Math.abs(py - ya) <= tol; break;
        case 'text': { const w = (d.text ?? '').length * 7 + 12; hit = px >= xa - 2 && px <= xa + w && py >= ya - 20 && py <= ya + 2; break; }
        case 'note': { const w = Math.min(220, Math.max(60, (d.text ?? '').length * 6.5 + 16)); hit = px >= xa && px <= xa + w && py >= ya - 44 && py <= ya; break; }
        case 'callout': { const w = (this.fmt(d.a.p).length + (d.text ?? '').length) * 7 + 24; hit = px >= xa - 4 && px <= xa + w && py >= ya - 34 && py <= ya + 4; break; }
        case 'trend': case 'arrow': hit = two && distToSegment(px, py, xa, ya, xb, yb) <= tol; break;
        case 'ray': case 'xline': if (two) { const [x1, y1, x2, y2] = extendLine(xa, ya, xb, yb, width, d.kind === 'xline', true); const right = xb >= xa; hit = d.kind === 'ray' ? distToSegment(px, py, xa, ya, right ? x2 : x1, right ? y2 : y1) <= tol : distToSegment(px, py, x1, y1, x2, y2) <= tol; } break;
        case 'channel': if (two && d.c) { const yc = this.y(d.c.p), off = d.c.p - d.a.p, yb2 = this.y(d.b!.p + off); hit = distToSegment(px, py, xa, ya, xb, yb) <= tol || (yc !== null && yb2 !== null && distToSegment(px, py, xa, yc, xb, yb2) <= tol); } break;
        case 'circle': if (two) { const r = Math.hypot(xb - xa, yb - ya); hit = Math.abs(Math.hypot(px - xa, py - ya) - r) <= tol || Math.hypot(px - xa, py - ya) < r; } break;
        case 'path': case 'brush': hit = this.polyHit(d.pts, px, py, tol); break;
        case 'fibext': if (two && d.c) { const xc = this.x(d.c.t); if (xc !== null) { const lv = d.levels ?? [...FIB_EXT_LEVELS]; const ys = lv.map(l => this.y(fibExtPrice(d.a, d.b!, d.c!, l))).filter((v): v is Coordinate => v !== null); hit = px >= xc - tol && px <= xc + Math.max(60, Math.abs(xb - xa)) + tol && ys.some(v => Math.abs(py - v) <= tol); } } break;
        case 'rect': case 'fib': case 'prange': case 'drange': hit = inBox(); break;
        case 'long': case 'short': { const yc = d.c ? this.y(d.c.p) : null; hit = two && yc !== null && px >= Math.min(xa, xb) && px <= Math.max(xa, xb, xa + 24) && py >= Math.min(yb, yc) - tol && py <= Math.max(yb, yc) + tol; break; }
      }
      if (hit) {
        if (d.id === this.selected) for (const [h, x, y] of this.handles(d)) if (x !== null && y !== null && Math.hypot(px - x, py - y) <= tol + 2) return { id: d.id, handle: h };
        return { id: d.id, handle: 'body' };
      }
    }
    return null;
  }

  private label(ctx: Ctx, text: string, x: number, y: number, bg: string, fg: string, align: 'left' | 'center' | 'right' = 'left') {
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    const w = ctx.measureText(text).width + 10, left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(left, y - 9, w, 18, 3); ctx.fill();
    ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(text, left + 5, y);
  }
  private arrowHead(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, size: number) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - size * Math.cos(ang - 0.45), y2 - size * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - size * Math.cos(ang + 0.45), y2 - size * Math.sin(ang + 0.45));
    ctx.closePath(); ctx.fill();
  }
  private poly(ctx: Ctx, pts: Pt[] | undefined) {
    if (!pts) return;
    ctx.beginPath(); let started = false;
    for (const p of pts) { const x = this.x(p.t), y = this.y(p.p); if (x === null || y === null) continue; if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; } }
    ctx.stroke();
  }

  private drawOne(ctx: Ctx, d: Drawing, width: number, height: number, draft: boolean) {
    const xa = this.x(d.a.t), ya = this.y(d.a.p);
    if (xa === null || ya === null) return;
    const xb = d.b ? this.x(d.b.t) : null, yb = d.b ? this.y(d.b.p) : null, sel = d.id === this.selected || draft;
    const lw = (d.width ?? (d.kind === 'brush' ? 2 : 1.5)) + (sel && d.kind !== 'brush' ? 0.5 : 0);
    ctx.strokeStyle = d.color; ctx.fillStyle = d.color; ctx.lineWidth = lw; ctx.setLineDash(dashOf(d, lw)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    if (!draft) this.lastDraw.push({ name: `Drawing ${d.kind} ${d.id}`, price: d.a.p, drawnY: ya });
    const two = xb !== null && yb !== null;
    switch (d.kind) {
      case 'hline': line(0, ya, width, ya); break;
      case 'hray': line(xa, ya, width, ya); break;
      case 'vline': line(xa, 0, xa, height); break;
      case 'trend': if (two) line(xa, ya, xb, yb); break;
      case 'arrow': if (two) { line(xa, ya, xb, yb); ctx.setLineDash([]); this.arrowHead(ctx, xa, ya, xb, yb, 8 + lw * 2); } break;
      case 'ray': if (two) { const [x1, y1, x2, y2] = extendLine(xa, ya, xb, yb, width, false, true); if (xb >= xa) line(xa, ya, x2, y2); else { const [l1, m1] = extendLine(xa, ya, xb, yb, width, true, false); line(xa, ya, l1, m1); void x1; void y1; } } break;
      case 'xline': if (two) { const [x1, y1, x2, y2] = extendLine(xa, ya, xb, yb, width, true, true); line(x1, y1, x2, y2); } break;
      case 'channel': if (two) {
        line(xa, ya, xb, yb);
        if (d.c) {
          const off = d.c.p - d.a.p, yc = this.y(d.c.p), yb2 = this.y(d.b!.p + off), ym = this.y(d.a.p + off / 2), ybm = this.y(d.b!.p + off / 2);
          if (yc !== null && yb2 !== null) {
            line(xa, yc, xb, yb2);
            ctx.fillStyle = alpha(d.color, .1); ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.lineTo(xb, yb2); ctx.lineTo(xa, yc); ctx.closePath(); ctx.fill();
            if (ym !== null && ybm !== null) { ctx.setLineDash([4, 4]); ctx.lineWidth = 1; line(xa, ym, xb, ybm); }
          }
        }
      } break;
      case 'circle': if (two) { const r = Math.hypot(xb - xa, yb - ya); ctx.beginPath(); ctx.arc(xa, ya, r, 0, Math.PI * 2); ctx.fillStyle = alpha(d.color, .12); ctx.fill(); ctx.stroke(); } break;
      case 'path': this.poly(ctx, d.pts); break;
      case 'brush': this.poly(ctx, d.pts); break;
      case 'text': this.label(ctx, d.text || 'Text', xa, ya - 9, alpha(this.colors.labelText, .8), d.color); break;
      case 'note': {
        const text = d.text || 'Note'; ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
        const w = Math.min(220, Math.max(60, ctx.measureText(text).width + 16));
        ctx.setLineDash([]); ctx.fillStyle = alpha(d.color, .92); ctx.beginPath(); ctx.roundRect(xa, ya - 44, w, 36, 4); ctx.fill();
        ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xa + 8, ya - 9); ctx.lineTo(xa + 16, ya - 9); ctx.closePath(); ctx.fill();
        ctx.fillStyle = textOn(d.color); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        let shown = text; while (shown.length > 1 && ctx.measureText(shown).width > w - 16) shown = shown.slice(0, -2) + '…';
        ctx.fillText(shown, xa + 8, ya - 26);
      } break;
      case 'callout': {
        ctx.setLineDash([]); const txt = `${this.fmt(d.a.p)}${d.text ? `  ${d.text}` : ''}`;
        ctx.beginPath(); ctx.arc(xa, ya, 3, 0, Math.PI * 2); ctx.fill();
        line(xa, ya, xa + 10, ya - 16);
        this.label(ctx, txt, xa + 10, ya - 22, d.color, textOn(d.color));
      } break;
      case 'rect': if (two) { ctx.fillStyle = alpha(d.color, .14); ctx.fillRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya)); ctx.strokeRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya)); } break;
      case 'fib': if (two && d.b) {
        const left = Math.min(xa, xb), right = Math.max(xa, xb);
        let prevY: number | null = null;
        for (const level of d.levels ?? FIB_LEVELS) {
          const price = fibPrice(d.a, d.b, level), y = this.y(price);
          if (y === null) continue;
          if (prevY !== null) { ctx.fillStyle = alpha(d.color, level === 0.618 || level === 0.5 ? .12 : .05); ctx.fillRect(left, Math.min(prevY, y), right - left, Math.abs(y - prevY)); }
          ctx.lineWidth = level === 0.5 || level === 0.618 ? lw : Math.max(1, lw - 0.5); line(left, y, right, y);
          ctx.fillStyle = d.color; ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
          ctx.fillText(`${level} (${this.fmt(price)})`, left + 3, y - 2);
          prevY = y;
        }
        ctx.setLineDash([4, 4]); ctx.lineWidth = 1; line(xa, ya, xb, yb); ctx.setLineDash([]);
      } break;
      case 'fibext': if (two && d.b) {
        ctx.save(); ctx.setLineDash([4, 4]); ctx.lineWidth = 1; line(xa, ya, xb, yb);
        const xc = d.c ? this.x(d.c.t) : null, yc = d.c ? this.y(d.c.p) : null;
        if (xc !== null && yc !== null) line(xb, yb, xc, yc);
        ctx.restore();
        if (d.c && xc !== null) {
          const span = Math.max(60, Math.abs(xb - xa));
          for (const level of d.levels ?? FIB_EXT_LEVELS) {
            const price = fibExtPrice(d.a, d.b, d.c, level), y = this.y(price); if (y === null) continue;
            ctx.lineWidth = level === 1 || level === 1.618 ? lw : Math.max(1, lw - 0.5); line(xc, y, xc + span, y);
            ctx.fillStyle = d.color; ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
            ctx.fillText(`${level} (${this.fmt(price)})`, xc + 3, y - 2);
          }
        }
      } break;
      case 'prange': case 'drange': if (two && d.b) {
        const s = measureStats(d.a, d.b, this.minutes), left = Math.min(xa, xb), top = Math.min(ya, yb), w = Math.abs(xb - xa), h = Math.abs(yb - ya);
        ctx.fillStyle = alpha(d.color, .12); ctx.fillRect(left, top, w, h); ctx.setLineDash([]); ctx.lineWidth = 1;
        if (d.kind === 'prange') { const mx = left + w / 2; line(mx, ya, mx, yb); this.arrowHead(ctx, mx, ya, mx, yb, 7); line(left, ya, left + w, ya); line(left, yb, left + w, yb); }
        else { const my = top + h / 2; line(xa, my, xb, my); this.arrowHead(ctx, xa, my, xb, my, 7); line(xa, top, xa, top + h); line(xb, top, xb, top + h); }
        const sign = s.delta >= 0 ? '+' : '−';
        const txt = d.kind === 'prange' ? `${sign}${this.fmt(Math.abs(s.delta))} (${sign}${Math.abs(s.pct).toFixed(2)}%)` : `${Math.abs(s.bars)} bars · ${fmtDuration(s.seconds)}`;
        this.label(ctx, txt, left + w / 2, Math.max(ya, yb) + 14, d.color, textOn(d.color), 'center');
      } break;
      case 'long': case 'short': if (two && d.b && d.c) {
        const yc = this.y(d.c.p); if (yc === null) break;
        ctx.setLineDash([]);
        const left = Math.min(xa, xb), w = Math.max(24, Math.abs(xb - xa)), rr = riskReward(d.a.p, d.b.p, d.c.p);
        ctx.fillStyle = alpha(this.colors.up, .18); ctx.fillRect(left, Math.min(ya, yb), w, Math.abs(yb - ya));
        ctx.fillStyle = alpha(this.colors.down, .18); ctx.fillRect(left, Math.min(ya, yc), w, Math.abs(yc - ya));
        ctx.strokeStyle = this.colors.muted; ctx.lineWidth = 1; line(left, ya, left + w, ya);
        const pct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
        this.label(ctx, `Target ${this.fmt(d.b.p)} (${pct(rr.targetPct)})`, left + w / 2, yb + (yb < ya ? -11 : 11), this.colors.up, this.colors.labelText, 'center');
        this.label(ctx, `Stop ${this.fmt(d.c.p)} (${pct(rr.stopPct)})`, left + w / 2, yc + (yc > ya ? 11 : -11), this.colors.down, this.colors.labelText, 'center');
        this.label(ctx, `${d.kind === 'long' ? 'Long' : 'Short'} · R:R ${rr.ratio.toFixed(2)}`, left + w / 2, ya, alpha(this.colors.labelText, .85), this.colors.muted, 'center');
      } break;
    }
    ctx.setLineDash([]);
    if (sel) for (const [, x, y] of this.handles(d)) if (x !== null && y !== null) { ctx.beginPath(); ctx.arc(x, y, this.mobile ? 6 : 4, 0, Math.PI * 2); ctx.fillStyle = this.colors.labelText; ctx.fill(); ctx.strokeStyle = d.color; ctx.lineWidth = 1.5; ctx.stroke(); }
    if (sel && d.locked) { const b = this.bounds(d); if (b) this.label(ctx, 'Locked', b.right + 6, b.top, alpha(this.colors.labelText, .85), this.colors.muted); }
  }

  private drawMeasure(ctx: Ctx) {
    const m = this.measure; if (!m) return;
    const xa = this.x(m.a.t), ya = this.y(m.a.p), xb = this.x(m.b.t), yb = this.y(m.b.p);
    if (xa === null || ya === null || xb === null || yb === null) return;
    const s = measureStats(m.a, m.b, this.minutes), color = s.delta >= 0 ? this.colors.up : this.colors.down;
    ctx.fillStyle = alpha(color, .16); ctx.fillRect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya));
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.stroke();
    const sign = s.delta >= 0 ? '+' : '−';
    this.label(ctx, `${sign}${this.fmt(Math.abs(s.delta))} (${sign}${Math.abs(s.pct).toFixed(2)}%) · ${Math.abs(s.bars)} bars · ${fmtDuration(s.seconds)}`, (xa + xb) / 2, Math.max(ya, yb) + 14, color, this.colors.labelText, 'center');
  }
  private drawZoom(ctx: Ctx, height: number) {
    const z = this.zoomBox; if (!z) return;
    const xa = this.x(z.a.t), xb = this.x(z.b.t); if (xa === null || xb === null) return;
    ctx.fillStyle = alpha(this.colors.poc, .12); ctx.fillRect(Math.min(xa, xb), 0, Math.abs(xb - xa), height);
    ctx.strokeStyle = this.colors.poc; ctx.setLineDash([4, 3]); ctx.lineWidth = 1; ctx.strokeRect(Math.min(xa, xb), 0, Math.abs(xb - xa), height); ctx.setLineDash([]);
  }

  private views: IPrimitivePaneView[] = [{ zOrder: () => 'top', renderer: () => ({ draw: target => {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.lastDraw = [];
      if (this.hidden && !this.draft && !this.measure && !this.zoomBox) return;
      ctx.save();
      if (!this.hidden) for (const d of this.drawings) this.drawOne(ctx, d, mediaSize.width, mediaSize.height, false);
      if (this.draft) this.drawOne(ctx, this.draft, mediaSize.width, mediaSize.height, true);
      this.drawMeasure(ctx);
      this.drawZoom(ctx, mediaSize.height);
      ctx.restore();
    });
  } }) }];
  paneViews() { return this.views; }

  private axisViews: ISeriesPrimitiveAxisView[] = [];
  priceAxisViews() {
    if (this.hidden) return [];
    const levels = this.drawings.filter(d => d.kind !== 'vline' && d.kind !== 'brush' && d.kind !== 'path' && (d.kind === 'hline' || d.kind === 'hray' || d.id === this.selected));
    this.axisViews = levels.map(d => ({
      coordinate: () => this.y(d.a.p) ?? -1000,
      text: () => this.fmt(d.a.p),
      textColor: () => textOn(d.color),
      backColor: () => d.color,
      visible: () => d.kind !== 'text' || d.id === this.selected,
      tickVisible: () => true,
    }));
    return this.axisViews;
  }
}
