import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DRAW_COLORS, DRAW_WIDTHS, FIB_EXT_LEVELS, FIB_LEVELS, TEXT_KINDS, parseLevels, type Drawing, type LineDash } from '@/lib/drawing-data';

const NAMES: Record<string, string> = { trend: 'Trend line', ray: 'Ray', xline: 'Extended line', hray: 'Horizontal ray', hline: 'Horizontal line', vline: 'Vertical line', channel: 'Parallel channel', rect: 'Rectangle', circle: 'Circle', path: 'Path', brush: 'Brush', fib: 'Fib retracement', fibext: 'Fib extension', text: 'Text', note: 'Note', arrow: 'Arrow', callout: 'Price label', long: 'Long position', short: 'Short position', prange: 'Price range', drange: 'Date range' };
export const drawingName = (k: string) => NAMES[k] ?? k;

/** Detailed properties for one drawing: style, exact prices, text and Fib levels. */
export function DrawingSettingsDialog({ drawing, onClose, onSave, fmt }: { drawing: Drawing | null; onClose: () => void; onSave: (d: Drawing) => void; fmt: (p: number) => string }) {
  const [d, setD] = useState<Drawing | null>(drawing);
  const [levels, setLevels] = useState('');
  const [prices, setPrices] = useState<{ a: string; b: string; c: string }>({ a: '', b: '', c: '' });
  useEffect(() => {
    setD(drawing);
    if (!drawing) return;
    setLevels((drawing.levels ?? (drawing.kind === 'fibext' ? [...FIB_EXT_LEVELS] : [...FIB_LEVELS])).join(', '));
    setPrices({ a: String(drawing.a.p), b: drawing.b ? String(drawing.b.p) : '', c: drawing.c ? String(drawing.c.p) : '' });
  }, [drawing]);
  if (!d) return null;
  const fixed = d.kind === 'long' || d.kind === 'short';
  const hasPrices = d.kind !== 'path' && d.kind !== 'brush' && d.kind !== 'vline';
  const save = () => {
    let out: Drawing = { ...d };
    if (hasPrices) {
      const a = Number(prices.a), b = Number(prices.b), c = Number(prices.c);
      if (Number.isFinite(a) && prices.a.trim()) out = { ...out, a: { ...out.a, p: a } };
      if (out.b && Number.isFinite(b) && prices.b.trim()) out = { ...out, b: { ...out.b, p: b } };
      if (out.c && Number.isFinite(c) && prices.c.trim()) out = { ...out, c: { ...out.c, p: c } };
    }
    if (d.kind === 'fib' || d.kind === 'fibext') { const lv = parseLevels(levels); if (lv.length) out = { ...out, levels: lv }; }
    onSave(out); onClose();
  };
  const priceLabel = (k: 'a' | 'b' | 'c') => fixed ? ({ a: 'Entry', b: 'Target', c: 'Stop' })[k] : d.kind === 'channel' && k === 'c' ? 'Channel offset price' : ({ a: 'Point 1 price', b: 'Point 2 price', c: 'Point 3 price' })[k];
  const field = 'h-8 w-full rounded border border-t-border bg-t-bg px-2 text-xs text-t-text outline-hidden focus:border-t-text';
  return <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-w-sm border-t-border bg-t-panel text-t-text" onKeyDown={e => e.stopPropagation()}>
      <DialogTitle className="text-sm">{drawingName(d.kind)} settings</DialogTitle>
      <DialogDescription className="text-xs text-t-muted">Changes apply to this drawing only.</DialogDescription>
      <div className="grid gap-3 text-xs">
        {!fixed && <div className="grid gap-1.5"><span className="text-t-muted">Colour</span><div className="flex flex-wrap gap-1.5">
          {DRAW_COLORS.map(c => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={d.color === c} className={`size-6 rounded-full border-2 ${d.color === c ? 'border-t-text' : 'border-transparent'}`} style={{ background: c }} onClick={() => setD({ ...d, color: c })} />)}
        </div></div>}
        {!TEXT_KINDS.includes(d.kind) && !fixed && <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1.5"><span className="text-t-muted">Thickness</span>
            <select className={field} value={d.width ?? 1.5} onChange={e => setD({ ...d, width: Number(e.target.value) })}>
              <option value={1.5}>Default</option>{DRAW_WIDTHS.map(w => <option key={w} value={w}>{w}px</option>)}
            </select></label>
          <label className="grid gap-1.5"><span className="text-t-muted">Line style</span>
            <select className={field} value={d.dash ?? 'solid'} onChange={e => setD({ ...d, dash: e.target.value as LineDash })}>
              <option value="solid">Solid</option><option value="dash">Dashed</option><option value="dot">Dotted</option>
            </select></label>
        </div>}
        {TEXT_KINDS.includes(d.kind) && <label className="grid gap-1.5"><span className="text-t-muted">Text</span>
          <input className={field} maxLength={80} value={d.text ?? ''} onChange={e => setD({ ...d, text: e.target.value })} /></label>}
        {hasPrices && <div className="grid gap-2">
          {(['a', 'b', 'c'] as const).filter(k => k === 'a' || (k === 'b' && !!d.b) || (k === 'c' && !!d.c)).map(k =>
            <label key={k} className="grid gap-1"><span className="text-t-muted">{priceLabel(k)} <span className="opacity-70">(now {fmt(k === 'a' ? d.a.p : k === 'b' ? d.b?.p ?? 0 : d.c?.p ?? 0)})</span></span>
              <input className={field} inputMode="decimal" value={prices[k]} onChange={e => setPrices({ ...prices, [k]: e.target.value })} /></label>)}
        </div>}
        {(d.kind === 'fib' || d.kind === 'fibext') && <label className="grid gap-1.5"><span className="text-t-muted">Levels (comma separated)</span>
          <input className={field} value={levels} onChange={e => setLevels(e.target.value)} />
          <span className="text-[11px] text-t-muted">Example: 0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618</span></label>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={d.locked === true} onChange={e => setD({ ...d, locked: e.target.checked })} /> Lock this drawing</label>
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="rounded px-3 py-1.5 text-xs text-t-muted hover:bg-t-border" onClick={onClose}>Cancel</button>
        <button type="button" className="rounded bg-t-text px-3 py-1.5 text-xs font-medium text-t-bg hover:opacity-90" onClick={save}>Save</button>
      </div>
    </DialogContent>
  </Dialog>;
}
