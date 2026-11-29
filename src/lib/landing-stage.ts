// Minimal stand-in for the lightweight-charts surface the terminal's series primitives read (time scale, series data,
// price <-> pixel), so landing previews run the terminal's own Footprint / Volume Profile / Whale / Liquidation drawing
// code on a plain canvas. Browser-safe, no chart instance, no sockets.
import type { OverlayChart } from './chart-overlays';

export type StageBar = { time: number; open: number; high: number; low: number; close: number };
export type StageView = { width: number; height: number; spacing: number; bars: StageBar[]; x: (index: number) => number; y: (price: number) => number; price: (y: number) => number };

export function stageChart(v: StageView): OverlayChart {
  const index = new Map(v.bars.map((b, i) => [b.time, i]));
  const timeScale = {
    options: () => ({ barSpacing: v.spacing }),
    getVisibleLogicalRange: () => ({ from: 0, to: v.bars.length - 1 }),
    getVisibleRange: () => null,
    timeToCoordinate: (t: unknown) => { const i = index.get(Number(t)); return i === undefined ? null : v.x(i); },
    width: () => v.width,
  };
  const chart = { timeScale: () => timeScale, paneSize: () => ({ width: v.width, height: v.height }), options: () => ({ layout: { fontSize: 10 } }) };
  const series = { data: () => v.bars, priceToCoordinate: (p: number) => v.y(p), coordinateToPrice: (y: number) => v.price(y) };
  return { chart, series, probes: new Set(), host: { dataset: {} } } as unknown as OverlayChart;
}

type Paintable = { paneViews(): readonly { renderer(): { draw(target: unknown): void } | null }[] };
/** Runs a primitive's pane renderers against the canvas in media (CSS pixel) coordinates, as the chart would. */
export function paint(prim: Paintable, ctx: CanvasRenderingContext2D, width: number, height: number) {
  const target = { useMediaCoordinateSpace: (cb: (s: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void) => cb({ context: ctx, mediaSize: { width, height } }) };
  for (const view of prim.paneViews()) { ctx.save(); view.renderer()?.draw(target); ctx.restore(); }
}
