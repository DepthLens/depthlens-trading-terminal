// Browser-safe catalogue for the unified Tools panel: group order, labels and one-line descriptions.
export type ToolRow = { id: string; name: string; desc: string; kind?: 'info' | 'heatmap' };
export const TOOL_GROUPS: { title: string; rows: ToolRow[] }[] = [
  { title: 'Chart', rows: [
    { id: 'Volume Profile', name: 'Volume Profile', desc: 'Traded volume at each price' },
  ] },
  { title: 'Order book', rows: [
    { id: 'Heatmap', name: 'Heatmap', desc: 'Resting orders over time with trade bubbles' },
    { id: 'DOM', name: 'DOM ladder', desc: 'Live bids and asks by price' },
    { id: 'Wall lines', name: 'Wall lines', desc: 'Marks large resting orders on the Heatmap', kind: 'heatmap' },
  ] },
  { title: 'Trades & delta', rows: [
    { id: 'Footprint', name: 'Footprint', desc: 'Buy and sell volume inside each candle' },
    { id: 'CVD', name: 'CVD', desc: 'Running total of buy minus sell volume' },
    { id: 'Whale Trades', name: 'Whale Trades', desc: 'Large trades marked on the chart' },
    { id: 'Time & Sales', name: 'Time & Sales', desc: 'Every trade as a live list on the Heatmap', kind: 'heatmap' },
  ] },
  { title: 'Pressure & flow', rows: [
    { id: 'Price Pressure', name: 'Price Pressure', desc: 'Who is pushing price right now' },
  ] },
  { title: 'Derivatives', rows: [
    { id: 'Liquidations', name: 'Liquidations', desc: 'Forced closes of leveraged positions' },
    { id: 'Funding Rate', name: 'Funding Rate', desc: 'Live funding, mark/index and next settlement' },
    { id: 'Open Interest', name: 'Open Interest', desc: 'Open contracts now and over time' },
  ] },
  { title: 'Setups', rows: [{ id: 'Flow Radar', name: 'Flow Radar', desc: 'Context markers from order flow' }] },
];
export function filterGroups(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return TOOL_GROUPS;
  return TOOL_GROUPS.map(g => ({ ...g, rows: g.rows.filter(r => `${r.name} ${r.desc} ${g.title}`.toLowerCase().includes(q)) })).filter(g => g.rows.length);
}
/** Tool switches after "Turn all off": every switchable tool off. */
export function allToolsOff(tools: Record<string, boolean>): Record<string, boolean> {
  const next: Record<string, boolean> = { ...tools };
  for (const g of TOOL_GROUPS) for (const r of g.rows) if (!r.kind) next[r.id] = false;
  return next;
}
