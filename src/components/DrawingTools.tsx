import { useEffect, useRef, useState, type MutableRefObject, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Crosshair, Dot, MousePointer2, Eraser, Slash, ArrowUpRight, MoveDiagonal, Minus, MoveRight, SeparatorVertical, Equal,
  Rows3, AlignVerticalSpaceAround, Square, Circle, Spline, Brush, Type, StickyNote, ArrowRight, Tag, TrendingUp, TrendingDown,
  Ruler, MoveVertical, MoveHorizontal, ZoomIn, Magnet, Eye, EyeOff, Lock, LockOpen, Trash2, Star, Copy,
  Settings2, Pencil, Undo2, Redo2, GripVertical, ChevronLeft, ChevronRight,
} from 'lucide-react';
import type { ProfileChart } from '@/components/VolumeProfile';
import type { PriceSpec } from '@/lib/market-data';
import { DrawingPrimitive, type Handle } from '@/lib/drawing-primitive';
import { DrawingSettingsDialog, drawingName } from '@/components/DrawingSettingsDialog';
import {
  DEFAULT_PREFS, DRAW_COLORS, DRAW_WIDTHS, DrawHistory, ONE_POINT, SHORTCUTS, TEXT_KINDS, THREE_POINT,
  cloneDrawing, defaultPosition, loadDrawings, loadPrefs, nextMagnet, saveDrawings, savePrefs, shiftPoint,
  type DrawKind, type DrawPrefs, type Drawing, type LineDash, type Pt, type ToolId,
} from '@/lib/drawing-data';

type ToolDef = { id: ToolId; label: string; icon: ReactNode; key?: string };
type Group = { id: string; label: string; tools: ToolDef[] };
const GROUPS: Group[] = [
  { id: 'cursor', label: 'Cursors', tools: [
    { id: 'cursor', label: 'Cross', icon: <Crosshair /> }, { id: 'dot', label: 'Dot', icon: <Dot /> },
    { id: 'arrowcur', label: 'Arrow', icon: <MousePointer2 /> }, { id: 'eraser', label: 'Eraser', icon: <Eraser /> }] },
  { id: 'lines', label: 'Lines', tools: [
    { id: 'trend', label: 'Trend line', icon: <Slash />, key: 'Alt+T' }, { id: 'ray', label: 'Ray', icon: <ArrowUpRight /> },
    { id: 'xline', label: 'Extended line', icon: <MoveDiagonal /> }, { id: 'hline', label: 'Horizontal line', icon: <Minus />, key: 'Alt+H' },
    { id: 'hray', label: 'Horizontal ray', icon: <MoveRight />, key: 'Alt+J' }, { id: 'vline', label: 'Vertical line', icon: <SeparatorVertical />, key: 'Alt+V' },
    { id: 'channel', label: 'Parallel channel', icon: <Equal /> }] },
  { id: 'fib', label: 'Fibonacci', tools: [
    { id: 'fib', label: 'Fib retracement', icon: <Rows3 />, key: 'Alt+F' }, { id: 'fibext', label: 'Fib extension', icon: <AlignVerticalSpaceAround /> }] },
  { id: 'shapes', label: 'Shapes', tools: [
    { id: 'rect', label: 'Rectangle', icon: <Square /> }, { id: 'circle', label: 'Circle', icon: <Circle /> },
    { id: 'path', label: 'Path', icon: <Spline /> }, { id: 'brush', label: 'Brush', icon: <Brush /> }] },
  { id: 'notes', label: 'Annotation', tools: [
    { id: 'text', label: 'Text', icon: <Type /> }, { id: 'note', label: 'Note', icon: <StickyNote /> },
    { id: 'arrow', label: 'Arrow marker', icon: <ArrowRight /> }, { id: 'callout', label: 'Price label', icon: <Tag /> }] },
  { id: 'positions', label: 'Positions', tools: [
    { id: 'long', label: 'Long position', icon: <TrendingUp /> }, { id: 'short', label: 'Short position', icon: <TrendingDown /> }] },
  { id: 'measure', label: 'Measure', tools: [
    { id: 'measure', label: 'Measure (Shift+click)', icon: <Ruler /> }, { id: 'prange', label: 'Price range', icon: <MoveVertical /> },
    { id: 'drange', label: 'Date range', icon: <MoveHorizontal /> }] },
  { id: 'zoom', label: 'Zoom', tools: [{ id: 'zoom', label: 'Zoom in (drag an area)', icon: <ZoomIn /> }] },
];
const ALL_TOOLS = GROUPS.flatMap(g => g.tools);
const toolDef = (id: ToolId) => ALL_TOOLS.find(t => t.id === id);
const isPointer = (t: ToolId) => t === 'cursor' || t === 'dot' || t === 'arrowcur';
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function DrawingTools({ chartRef, hostRef, symbol, minutes, spec, mobile, revision }: { chartRef: MutableRefObject<ProfileChart | null>; hostRef: MutableRefObject<HTMLDivElement | null>; symbol: string; minutes: number; spec: PriceSpec; mobile: boolean; revision: number }) {
  const [tool, setToolState] = useState<ToolId>('cursor');
  const [prefs, setPrefsState] = useState<DrawPrefs>(DEFAULT_PREFS);
  const [selected, setSelected] = useState<Drawing | null>(null);
  const [count, setCount] = useState(0);
  const [, setHv] = useState(0);
  const [textEdit, setTextEdit] = useState<{ x: number; y: number; pt: Pt; kind: DrawKind; id?: string; value: string } | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  const [flyout, setFlyout] = useState<{ group: string; left: number; top: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string | null } | null>(null);
  const [settings, setSettings] = useState<Drawing | null>(null);
  const [pathActive, setPathActive] = useState(false);
  const [barPos, setBarPos] = useState<{ left: number; top: number } | null>(null);
  const [favPos, setFavPos] = useState<{ x: number; y: number } | null>(null);
  const toolRef = useRef(tool); toolRef.current = tool;
  const prefsRef = useRef(prefs); prefsRef.current = prefs;
  const primRef = useRef<DrawingPrimitive | null>(null);
  const listRef = useRef<Drawing[]>([]);
  const history = useRef(new DrawHistory());
  const clip = useRef<Drawing | null>(null);
  const finishPathRef = useRef<() => void>(() => {});

  useEffect(() => { const p = loadPrefs(); setPrefsState(p); setFavPos(p.favPos); }, []);
  const setPrefs = (p: DrawPrefs) => { setPrefsState(p); prefsRef.current = p; savePrefs(p); const prim = primRef.current; if (prim) { prim.hidden = p.hidden; if (p.hidden) { prim.selected = null; setSelected(null); } prim.update(); } };
  const setTool = (t: ToolId) => {
    setToolState(t); toolRef.current = t;
    const prim = primRef.current; if (prim) { prim.draft = null; prim.zoomBox = null; if (!isPointer(t)) { prim.selected = null; setSelected(null); } prim.update(); }
    setPathActive(false);
    const host = hostRef.current; if (host) host.style.cursor = t === 'cursor' ? '' : t === 'arrowcur' ? 'default' : t === 'eraser' ? 'not-allowed' : t === 'zoom' ? 'zoom-in' : 'crosshair';
    const pan = isPointer(t) || t === 'eraser', lines = t !== 'dot' && t !== 'arrowcur';
    chartRef.current?.chart.applyOptions({ handleScroll: { pressedMouseMove: pan, horzTouchDrag: pan, vertTouchDrag: false }, crosshair: { vertLine: { visible: lines }, horzLine: { visible: lines } } });
  };
  const commit = (list: Drawing[], record = true) => {
    if (record) history.current.record(listRef.current);
    listRef.current = list; setCount(list.length); setHv(v => v + 1); saveDrawings(symbol, list);
    const prim = primRef.current; if (prim) { prim.drawings = list; setSelected(list.find(d => d.id === prim.selected) ?? null); prim.update(); }
  };
  const select = (id: string | null) => { const prim = primRef.current; if (!prim) return; prim.selected = id; setSelected(listRef.current.find(d => d.id === id) ?? null); prim.update(); };
  const remove = (id: string) => { if (primRef.current?.selected === id) select(null); commit(listRef.current.filter(d => d.id !== id)); };
  const patch = (id: string, change: Partial<Drawing>) => commit(listRef.current.map(d => d.id === id ? { ...d, ...change } : d));
  const undo = () => { const prev = history.current.undo(listRef.current); if (prev) commit(prev, false); };
  const redo = () => { const next = history.current.redo(listRef.current); if (next) commit(next, false); };
  const clone = (d: Drawing) => { const prim = primRef.current; const c = cloneDrawing(d, (prim?.step ?? 60) * 5, newId()); commit([...listRef.current, c]); select(c.id); };
  const paste = () => { if (clip.current) { clone(clip.current); clip.current = listRef.current[listRef.current.length - 1] ?? clip.current; } };
  const afterCreate = (d: Drawing) => { commit([...listRef.current, d]); if (prefsRef.current.keep) { setTool(toolRef.current); } else { setTool('cursor'); select(d.id); } };

  useEffect(() => {
    const api = chartRef.current, host = hostRef.current;
    if (!api || !host) return;
    setPortal(host.parentElement);
    const prim = new DrawingPrimitive(api, minutes, spec, api.colors, mobile);
    prim.hidden = prefsRef.current.hidden;
    const list = loadDrawings(symbol); listRef.current = list; prim.drawings = list; setCount(list.length); setSelected(null);
    history.current.clear();
    api.series.attachPrimitive(prim); api.probes.add(prim); primRef.current = prim;
    setTool(toolRef.current);
    let pressed: { x: number; y: number } | null = null, waiting = false, consumed = false, stage = 1, measuring = false;
    let drag: { id: string; handle: Handle; start: Pt; startL: number; orig: Drawing; before: Drawing[] } | null = null;
    const local = (e: { clientX: number; clientY: number }) => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const inPane = (x: number, y: number) => { const s = api.chart.paneSize(); return x >= 0 && y >= 0 && x <= s.width && y <= s.height; };
    const point = (x: number, y: number, free = false) => prim.toPoint(x, y, prefsRef.current.magnet, free);
    const reset = () => { pressed = null; waiting = false; stage = 1; };
    const finishDraft = () => {
      const d = prim.draft; if (!d || !d.b) { prim.draft = null; reset(); return; }
      if (THREE_POINT.includes(d.kind) && stage === 1) { stage = 2; waiting = true; pressed = null; prim.draft = { ...d, c: d.kind === 'channel' ? { t: d.a.t, p: d.a.p } : { ...d.b } }; prim.update(); return; }
      prim.draft = null; reset();
      let out: Drawing = d;
      if (d.kind === 'long' || d.kind === 'short') { const pos = defaultPosition(d.kind, d.a.p, d.b.p); out = { ...d, b: { t: d.b.t === d.a.t ? d.a.t + prim.step * 20 : d.b.t, p: pos.target }, c: { t: d.b.t, p: pos.stop } }; }
      afterCreate(out);
    };
    const finishPath = () => {
      const d = prim.draft; if (!d || d.kind !== 'path' || !d.pts) return;
      const pts = d.pts.slice(0, -1); prim.draft = null; reset(); setPathActive(false);
      if (pts.length >= 2) afterCreate({ ...d, a: pts[0]!, pts }); else prim.update();
    };
    finishPathRef.current = finishPath;
    const consume = (e: Event) => { e.preventDefault(); e.stopPropagation(); consumed = true; };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const { x, y } = local(e); if (!inPane(x, y)) return;
      setMenu(null);
      const t = toolRef.current;
      if (isPointer(t)) {
        if (prim.measure && !pressed) { prim.measure = null; prim.update(); }
        if (e.shiftKey) { const pt = point(x, y); if (pt) { consume(e); prim.measure = { a: pt, b: pt }; pressed = { x, y }; measuring = true; prim.update(); } return; }
        if (prefsRef.current.hidden) return;
        const hit = prim.hit(x, y);
        if (!hit) { if (prim.selected) select(null); return; }
        consume(e); select(hit.id);
        const orig = listRef.current.find(d => d.id === hit.id), start = point(x, y), l = prim.logicalAt(x);
        if (orig && !orig.locked && !prefsRef.current.locked && start && l !== null) drag = { id: hit.id, handle: hit.handle, start, startL: l, orig, before: listRef.current };
        return;
      }
      if (t === 'eraser') { const hit = prefsRef.current.hidden ? null : prim.hit(x, y); if (hit) { consume(e); const d = listRef.current.find(v => v.id === hit.id); if (d && !d.locked && !prefsRef.current.locked) remove(hit.id); } return; }
      consume(e);
      const pt = point(x, y); if (!pt) return;
      if (t === 'measure') {
        if (waiting && prim.measure) { prim.measure = { ...prim.measure, b: pt }; waiting = false; pressed = null; setTool('cursor'); prim.update(); return; }
        prim.measure = { a: pt, b: pt }; pressed = { x, y }; prim.update(); return;
      }
      if (t === 'zoom') { prim.zoomBox = { a: pt, b: pt }; pressed = { x, y }; prim.update(); return; }
      if (t === 'path') {
        if (prim.draft?.kind === 'path' && prim.draft.pts) { const pts = [...prim.draft.pts.slice(0, -1), pt, pt]; prim.draft = { ...prim.draft, pts }; prim.update(); return; }
        prim.draft = { id: newId(), kind: 'path', a: pt, pts: [pt, pt], color: DRAW_COLORS[0] }; setPathActive(true); prim.update(); return;
      }
      if (t === 'brush') { const fp = point(x, y, true) ?? pt; prim.draft = { id: newId(), kind: 'brush', a: fp, pts: [fp], color: DRAW_COLORS[1], width: 2 }; pressed = { x, y }; prim.update(); return; }
      if (waiting && prim.draft) {
        if (stage === 2) { prim.draft = { ...prim.draft, c: stageC(prim.draft, pt) }; stage = 3; finishDraftFinal(); return; }
        prim.draft = { ...prim.draft, b: pt }; finishDraft(); return;
      }
      const kind = t as DrawKind;
      if (TEXT_KINDS.includes(kind)) { const r = host.getBoundingClientRect(), pr = host.parentElement?.getBoundingClientRect(); setTextEdit({ x: x + r.left - (pr?.left ?? 0), y: y + r.top - (pr?.top ?? 0), pt, kind, value: '' }); if (!prefsRef.current.keep) setTool('cursor'); return; }
      const d: Drawing = { id: newId(), kind, a: pt, color: kind === 'arrow' ? DRAW_COLORS[1] : DRAW_COLORS[0] };
      if (ONE_POINT.includes(kind)) { afterCreate(d); return; }
      prim.draft = { ...d, b: pt }; pressed = { x, y }; stage = 1; prim.update();
    };
    const stageC = (d: Drawing, pt: Pt): Pt => d.kind === 'channel' && d.b ? { t: d.a.t, p: d.a.p + (pt.p - prim.priceOnLine(d.a, d.b, pt.t)) } : pt;
    const finishDraftFinal = () => { const d = prim.draft; prim.draft = null; reset(); if (d) afterCreate(d); };
    const move = (e: PointerEvent) => {
      const { x, y } = local(e);
      if (drag) {
        const pt = point(x, y), l = prim.logicalAt(x); if (!pt || l === null) return;
        const o = drag.orig, times = prim.times(); let next: Drawing;
        if (drag.handle === 'body') {
          const dl = Math.round(l - drag.startL), dp = pt.p - drag.start.p, sh = (p: Pt) => shiftPoint(times, prim.step, p, dl, dp);
          next = { ...o, a: sh(o.a), ...(o.b ? { b: sh(o.b) } : {}), ...(o.c ? { c: sh(o.c) } : {}), ...(o.pts ? { pts: o.pts.map(sh) } : {}) };
        } else if (drag.handle.startsWith('p') && o.pts) { const i = Number(drag.handle.slice(1)); const pts = o.pts.map((p, j) => j === i ? pt : p); next = { ...o, pts, a: pts[0]! }; }
        else if (drag.handle === 'c') next = { ...o, ...(o.c ? { c: o.kind === 'long' || o.kind === 'short' || o.kind === 'channel' ? { ...o.c, p: o.kind === 'channel' ? stageC(o, pt).p : pt.p } : pt } : {}) };
        else next = { ...o, [drag.handle]: pt };
        listRef.current = listRef.current.map(d => d.id === next.id ? next : d); prim.drawings = listRef.current; prim.update(); return;
      }
      if (prim.draft?.kind === 'brush' && pressed) {
        const pts = prim.draft.pts ?? [], last = pts[pts.length - 1], lx = last ? prim.x(last.t) : null, ly = last ? prim.y(last.p) : null;
        if (lx === null || ly === null || Math.hypot(x - lx, y - ly) > 3) { const pt = point(x, y, true); if (pt) { prim.draft = { ...prim.draft, pts: [...pts, pt] }; prim.update(); } }
        return;
      }
      if (prim.draft?.kind === 'path' && prim.draft.pts) { const pt = point(x, y); if (pt) { prim.draft = { ...prim.draft, pts: [...prim.draft.pts.slice(0, -1), pt] }; prim.update(); } return; }
      if (prim.draft && stage === 2) { const pt = point(x, y); if (pt) { prim.draft = { ...prim.draft, c: stageC(prim.draft, pt) }; prim.update(); } return; }
      if (prim.draft && (pressed || waiting)) { const pt = point(x, y); if (pt) { prim.draft = { ...prim.draft, b: pt }; prim.update(); } return; }
      if (prim.zoomBox && pressed) { const pt = point(x, y, true); if (pt) { prim.zoomBox = { ...prim.zoomBox, b: pt }; prim.update(); } return; }
      if (prim.measure && (pressed || waiting)) { const pt = point(x, y); if (pt) { prim.measure = { ...prim.measure, b: pt }; prim.update(); } return; }
      if (isPointer(toolRef.current) && e.pointerType === 'mouse' && !prefsRef.current.locked) { const hit = inPane(x, y) ? prim.hit(x, y) : null; host.style.cursor = hit ? (hit.handle === 'body' ? 'move' : 'pointer') : toolRef.current === 'arrowcur' ? 'default' : ''; }
    };
    const up = (e: PointerEvent) => {
      consumed = false;
      if (drag) { const before = drag.before; drag = null; history.current.record(before); commit(listRef.current, false); return; }
      if (!pressed) return;
      const { x, y } = local(e), moved = Math.hypot(x - pressed.x, y - pressed.y) > 5; pressed = null;
      if (prim.draft?.kind === 'brush') { const d = prim.draft; prim.draft = null; reset(); if (d.pts && d.pts.length >= 2) afterCreate({ ...d, a: d.pts[0]! }); else prim.update(); return; }
      if (prim.zoomBox) {
        const z = prim.zoomBox; prim.zoomBox = null;
        if (moved) { const times = prim.times(), la = prim.logicalAt(prim.x(z.a.t) ?? 0), lb = prim.logicalAt(prim.x(z.b.t) ?? 0); if (la !== null && lb !== null && times.length) api.chart.timeScale().setVisibleLogicalRange({ from: Math.min(la, lb), to: Math.max(la, lb) }); }
        if (!prefsRef.current.keep) setTool('cursor'); prim.update(); return;
      }
      if (prim.draft) { if (moved) finishDraft(); else waiting = true; return; }
      if (prim.measure) { if (measuring) { measuring = false; return; } if (moved) { setTool('cursor'); waiting = false; } else waiting = true; }
    };
    const block = (e: Event) => { if (consumed || drag || (!isPointer(toolRef.current) && toolRef.current !== 'eraser')) { const t = e as MouseEvent; if ('clientX' in t && !inPane(local(t).x, local(t).y)) return; e.stopPropagation(); } };
    const dbl = (e: MouseEvent) => {
      const { x, y } = local(e); if (!inPane(x, y)) return;
      if (prim.draft?.kind === 'path') { e.preventDefault(); e.stopPropagation(); finishPath(); return; }
      if (!isPointer(toolRef.current) || prefsRef.current.hidden) return;
      const hit = prim.hit(x, y); if (!hit) return;
      e.preventDefault(); e.stopPropagation();
      const d = listRef.current.find(v => v.id === hit.id); if (d) setSettings(d);
    };
    const context = (e: MouseEvent) => {
      const { x, y } = local(e); if (!inPane(x, y)) return;
      e.preventDefault(); e.stopPropagation();
      const hit = prefsRef.current.hidden ? null : prim.hit(x, y);
      if (hit) select(hit.id);
      const pr = host.parentElement?.getBoundingClientRect(), r = host.getBoundingClientRect();
      setMenu({ x: x + r.left - (pr?.left ?? 0), y: y + r.top - (pr?.top ?? 0), id: hit?.id ?? null });
    };
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.altKey && !mod) { const t = SHORTCUTS[e.code]; if (t) { e.preventDefault(); setTool(t); } return; }
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
      if (mod && e.code === 'KeyC' && prim.selected) { const d = listRef.current.find(v => v.id === prim.selected); if (d) clip.current = d; return; }
      if (mod && e.code === 'KeyV' && clip.current) { e.preventDefault(); paste(); return; }
      if (e.key === 'Enter' && prim.draft?.kind === 'path') { e.preventDefault(); finishPath(); return; }
      if (e.key === 'Escape') { prim.draft = null; prim.measure = null; prim.zoomBox = null; reset(); drag = null; select(null); setMenu(null); setTool('cursor'); prim.update(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && prim.selected) { const d = listRef.current.find(v => v.id === prim.selected); if (d && !d.locked && !prefsRef.current.locked) { e.preventDefault(); remove(d.id); } }
    };
    host.addEventListener('pointerdown', down, true);
    host.addEventListener('mousedown', block, true);
    host.addEventListener('touchstart', block, true);
    host.addEventListener('dblclick', dbl, true);
    host.addEventListener('contextmenu', context, true);
    host.addEventListener('pointermove', move);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key);
    return () => {
      host.removeEventListener('pointerdown', down, true); host.removeEventListener('mousedown', block, true); host.removeEventListener('touchstart', block, true);
      host.removeEventListener('dblclick', dbl, true); host.removeEventListener('contextmenu', context, true);
      host.removeEventListener('pointermove', move); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('keydown', key);
      api.probes.delete(prim); if (!api.disposed) { api.series.detachPrimitive(prim); api.chart.applyOptions({ crosshair: { vertLine: { visible: true }, horzLine: { visible: true } } }); }
      host.style.cursor = ''; if (primRef.current === prim) primRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, symbol, minutes, spec.precision, spec.minMove, mobile]);

  // Floating bar follows the selected drawing while the chart scrolls or zooms.
  useEffect(() => {
    const api = chartRef.current, host = hostRef.current, prim = primRef.current;
    if (!selected || !api || !host || !prim) { setBarPos(null); return; }
    const place = () => {
      const d = listRef.current.find(v => v.id === selected.id), b = d ? prim.bounds(d) : null;
      if (!b) { setBarPos(null); return; }
      const w = host.clientWidth, cx = (b.left + b.right) / 2;
      setBarPos({ left: host.offsetLeft + Math.max(150, Math.min(w - 150, cx)), top: host.offsetTop + (b.top > 56 ? b.top - 44 : Math.min(host.clientHeight - 40, b.bottom + 14)) });
    };
    place();
    const ts = api.chart.timeScale(); ts.subscribeVisibleLogicalRangeChange(place);
    const iv = window.setInterval(place, 500);
    return () => { if (!api.disposed) ts.unsubscribeVisibleLogicalRangeChange(place); window.clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, revision]);

  // Close the flyout and context menu on outside click.
  useEffect(() => {
    if (!flyout && !menu) return;
    const close = (e: PointerEvent) => { const el = e.target as HTMLElement | null; if (el?.closest('[data-draw-pop]')) return; setFlyout(null); setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFlyout(null); setMenu(null); } };
    window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc); };
  }, [flyout, menu]);

  const saveText = () => {
    const edit = textEdit; setTextEdit(null); if (!edit) return;
    const value = edit.value.trim();
    if (edit.id) { if (!value && edit.kind !== 'callout') remove(edit.id); else patch(edit.id, { text: value }); return; }
    if (!value && edit.kind !== 'callout') return;
    const d: Drawing = { id: newId(), kind: edit.kind, a: edit.pt, color: edit.kind === 'text' ? DRAW_COLORS[4] : edit.kind === 'note' ? DRAW_COLORS[1] : DRAW_COLORS[0], ...(value ? { text: value } : {}) };
    commit([...listRef.current, d]); if (!prefsRef.current.keep) select(d.id);
  };
  const editText = (d: Drawing) => {
    const prim = primRef.current, host = hostRef.current; if (!prim || !host) return;
    const x = prim.x(d.a.t) ?? 20, y = prim.y(d.a.p) ?? 20;
    setTextEdit({ x: x + host.offsetLeft, y: y + host.offsetTop, pt: d.a, kind: d.kind, id: d.id, value: d.text ?? '' });
  };
  const clearAll = () => { if (!listRef.current.length) return; if (window.confirm(`Remove all ${listRef.current.length} drawings on ${symbol}? You can undo with Ctrl+Z.`)) { select(null); commit([]); } };
  const pick = (g: Group, t: ToolId) => { setPrefs({ ...prefsRef.current, groupSel: { ...prefsRef.current.groupSel, [g.id]: t } }); setTool(t); setFlyout(null); };
  const toggleFav = (t: ToolId) => { const favs = prefs.favs.includes(t) ? prefs.favs.filter(f => f !== t) : [...prefs.favs, t]; setPrefs({ ...prefs, favs }); };
  const pickAny = (t: ToolId) => setTool(tool === t && !isPointer(t) ? 'cursor' : t);

  // Hairline, square-cornered buttons with a thin-stroke icon; the active tool gets a tinted fill and an accent edge.
  const btn = (active: boolean) => `relative grid size-8 shrink-0 place-items-center rounded-[3px] transition-colors duration-150 [&_svg]:size-[17px] [&_svg]:stroke-[1.6] ${active ? 'bg-t-text/[0.10] text-t-text shadow-[inset_2px_0_0_var(--t-accent)]' : 'text-t-muted hover:bg-t-text/[0.06] hover:text-t-text'}`;
  const tip = (t: ToolDef) => t.key ? `${t.label} (${t.key})` : t.label;
  const magnetLabel = prefs.magnet === 'off' ? 'Magnet off' : prefs.magnet === 'weak' ? 'Weak magnet' : 'Strong magnet';
  const rail = <div role="toolbar" aria-label="Drawing tools" aria-orientation="vertical" data-testid="drawing-toolbar" className={mobile ? 'draw-rail-in flex h-full w-11 flex-col items-center gap-px overflow-y-auto rounded-r-[4px] border border-l-0 border-t-border bg-t-panel/95 py-1 shadow-[4px_0_16px_-8px_rgb(0_0_0/0.6)] backdrop-blur-sm' : 'flex w-11 shrink-0 flex-col items-center gap-px overflow-y-auto border-r border-t-border bg-t-panel py-1'}>
    {GROUPS.map((g, i) => {
      const activeId = g.tools.some(t => t.id === tool) ? tool : prefs.groupSel[g.id] ?? g.tools[0]!.id;
      const def = toolDef(activeId) ?? g.tools[0]!;
      return <div key={g.id} className="group/tool relative flex flex-col items-center">
        {(i === 1 || i === 6) && <span aria-hidden className="my-1 h-px w-6 bg-t-border" />}
        <button type="button" title={tip(def)} aria-label={def.label} aria-pressed={tool === def.id} className={btn(tool === def.id)} onClick={() => pickAny(def.id)}>{def.icon}</button>
        {g.tools.length > 1 && <button type="button" data-draw-pop aria-label={`More ${g.label.toLowerCase()} tools`} aria-expanded={flyout?.group === g.id} title={`${g.label}: more tools`}
          className="absolute bottom-0 right-0 grid size-3 place-items-center text-t-muted/50 transition-colors group-hover/tool:text-t-muted hover:!text-t-text"
          onClick={e => { const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect(); setFlyout(flyout?.group === g.id ? null : { group: g.id, left: r.right + 6, top: r.top }); }}>
          <svg viewBox="0 0 5 5" className="!size-[5px]" fill="currentColor"><path d="M5 0v5H0z" /></svg>
        </button>}
      </div>;
    })}
    <div className="mt-auto flex flex-col items-center gap-px pt-1">
      <span aria-hidden className="mb-1 h-px w-6 bg-t-border" />
      <button type="button" title={`${magnetLabel} (click to change)`} aria-label={magnetLabel} aria-pressed={prefs.magnet !== 'off'} className={btn(prefs.magnet !== 'off')} onClick={() => setPrefs({ ...prefs, magnet: nextMagnet(prefs.magnet) })}><Magnet />{prefs.magnet !== 'off' && <span className="absolute bottom-0.5 right-0.5 text-[7px] font-semibold leading-none text-t-muted">{prefs.magnet === 'weak' ? 'W' : 'S'}</span>}</button>
      <button type="button" title={prefs.keep ? 'Keep drawing mode: on' : 'Keep drawing mode: off'} aria-label="Keep drawing mode" aria-pressed={prefs.keep} className={btn(prefs.keep)} onClick={() => setPrefs({ ...prefs, keep: !prefs.keep })}><Pencil /></button>
      <button type="button" title={prefs.locked ? 'Unlock drawings' : 'Lock all drawings'} aria-label={prefs.locked ? 'Unlock drawings' : 'Lock all drawings'} aria-pressed={prefs.locked} className={btn(prefs.locked)} onClick={() => setPrefs({ ...prefs, locked: !prefs.locked })}>{prefs.locked ? <Lock /> : <LockOpen />}</button>
      <button type="button" title={prefs.hidden ? 'Show drawings' : 'Hide drawings'} aria-label={prefs.hidden ? 'Show drawings' : 'Hide drawings'} aria-pressed={prefs.hidden} className={btn(prefs.hidden)} onClick={() => setPrefs({ ...prefs, hidden: !prefs.hidden })}>{prefs.hidden ? <EyeOff /> : <Eye />}</button>
      <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.current.past.length} className={`${btn(false)} disabled:opacity-40`} onClick={undo}><Undo2 /></button>
      <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!history.current.future.length} className={`${btn(false)} disabled:opacity-40`} onClick={redo}><Redo2 /></button>
      <button type="button" title="Remove all drawings" aria-label="Remove all drawings" disabled={!count} className={`${btn(false)} disabled:opacity-40`} onClick={clearAll}><Trash2 /></button>
    </div>
  </div>;

  const flyGroup = flyout ? GROUPS.find(g => g.id === flyout.group) : undefined;
  const flyoutEl = flyGroup && flyout && typeof document !== 'undefined' && createPortal(
    <div data-draw-pop role="menu" aria-label={`${flyGroup.label} tools`} className="fixed z-50 min-w-52 rounded-[4px] border border-t-border bg-t-panel py-1 text-t-text shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] ps-in"
      style={{ left: Math.min(flyout.left, window.innerWidth - 220), top: Math.min(flyout.top, window.innerHeight - flyGroup.tools.length * 34 - 30) }}>
      <div className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-t-muted">{flyGroup.label}</div>
      {flyGroup.tools.map(t => <div key={t.id} className={`flex items-center gap-1 ${tool === t.id ? 'bg-t-text/[0.10] shadow-[inset_2px_0_0_var(--t-accent)]' : 'hover:bg-t-text/[0.06]'}`}>
        <button type="button" role="menuitem" className="flex flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left text-xs [&_svg]:size-4 [&_svg]:stroke-[1.6] [&_svg]:text-t-muted" onClick={() => pick(flyGroup, t.id)}>
          {t.icon}<span className="flex-1">{t.label}</span>{t.key && <span className="font-mono text-[10px] text-t-muted">{t.key}</span>}
        </button>
        <button type="button" aria-label={prefs.favs.includes(t.id) ? `Remove ${t.label} from favourites` : `Add ${t.label} to favourites`} aria-pressed={prefs.favs.includes(t.id)}
          className="grid size-7 place-items-center text-t-muted hover:text-t-text [&_svg]:size-3.5" onClick={() => toggleFav(t.id)}>
          <Star className={prefs.favs.includes(t.id) ? 'fill-current text-[#F5C518]' : ''} />
        </button>
      </div>)}
    </div>, document.body);

  const startFavDrag = (e: ReactPointerEvent) => {
    const parent = portal; if (!parent) return;
    e.preventDefault();
    const pr = parent.getBoundingClientRect(), start = favPos ?? { x: 8, y: 8 }, ox = e.clientX, oy = e.clientY;
    let last = start;
    const mv = (ev: PointerEvent) => { last = { x: Math.max(0, Math.min(pr.width - 60, start.x + ev.clientX - ox)), y: Math.max(0, Math.min(pr.height - 36, start.y + ev.clientY - oy)) }; setFavPos(last); };
    const end = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); setPrefs({ ...prefsRef.current, favPos: last }); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end);
  };

  const sel = selected;
  const smallBtn = 'grid size-6 place-items-center rounded text-t-muted hover:bg-t-border hover:text-t-text [&_svg]:size-3.5';
  const overlays = portal && createPortal(<>
    {mobile && <div className="absolute bottom-12 left-0 top-14 z-20 flex items-start">
      {mobileOpen && rail}
      {/* Slim edge tab docked to the chart's left edge; the rail slides out from it instead of a floating button. */}
      <button type="button" aria-label={mobileOpen ? 'Close drawing tools' : 'Drawing tools'} aria-expanded={mobileOpen} data-testid="drawing-dock-tab"
        className={`grid h-11 w-5 place-items-center rounded-r-[4px] border border-l-0 border-t-border bg-t-panel/90 text-t-muted backdrop-blur-sm transition-colors hover:text-t-text [&_svg]:size-3.5 ${mobileOpen ? 'mt-1' : ''}`} onClick={() => setMobileOpen(o => !o)}>{mobileOpen ? <ChevronLeft /> : <ChevronRight />}</button>
    </div>}
    {prefs.favs.length > 0 && <div role="toolbar" aria-label="Favourite drawing tools" className="absolute z-20 flex items-center gap-0.5 rounded-md border border-t-border bg-t-panel/95 p-0.5 shadow-lg"
      style={{ left: favPos?.x ?? (mobile ? 28 : 8), top: favPos?.y ?? 34 }}>
      <span onPointerDown={startFavDrag} title="Drag to move" className="grid h-7 w-3 cursor-grab place-items-center text-t-muted touch-none [&_svg]:size-3"><GripVertical /></span>
      {prefs.favs.map(id => { const t = toolDef(id); return t && <button key={id} type="button" title={tip(t)} aria-label={`Favourite: ${t.label}`} aria-pressed={tool === id} className={`${btn(tool === id)} !size-7 [&_svg]:!size-4`} onClick={() => pickAny(id)}>{t.icon}</button>; })}
    </div>}
    {sel && !textEdit && barPos && <div role="toolbar" aria-label="Selected drawing" data-testid="drawing-selection-bar" className="absolute z-20 flex -translate-x-1/2 items-center gap-1 rounded-[4px] border border-t-border bg-t-panel/95 px-1.5 py-1 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.7)]" style={{ left: barPos.left, top: barPos.top }}>
      <span className="px-1 text-[10px] text-t-muted">{drawingName(sel.kind)}</span>
      {sel.kind !== 'long' && sel.kind !== 'short' && <>
        {DRAW_COLORS.map(c => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={sel.color === c} className={`size-4 rounded-[3px] ring-1 ring-inset ring-black/25 ${sel.color === c ? 'outline outline-1 outline-offset-1 outline-t-text' : ''}`} style={{ background: c }} onClick={() => patch(sel.id, { color: c })} />)}
        <span className="mx-0.5 h-4 w-px bg-t-border" />
      </>}
      {!TEXT_KINDS.includes(sel.kind) && sel.kind !== 'long' && sel.kind !== 'short' && <>
        {DRAW_WIDTHS.map(w => <button key={w} type="button" aria-label={`Thickness ${w}px`} aria-pressed={(sel.width ?? 1.5) === w} title={`${w}px`} className={`grid h-6 w-5 place-items-center rounded ${(sel.width ?? 1.5) === w ? 'bg-t-border' : 'hover:bg-t-border/60'}`} onClick={() => patch(sel.id, { width: w })}><span className="w-3 rounded-full bg-t-text" style={{ height: w }} /></button>)}
        <span className="mx-0.5 h-4 w-px bg-t-border" />
        {(['solid', 'dash', 'dot'] as LineDash[]).map(s => <button key={s} type="button" aria-label={`Line style ${s}`} aria-pressed={(sel.dash ?? 'solid') === s} className={`grid h-6 w-6 place-items-center rounded ${(sel.dash ?? 'solid') === s ? 'bg-t-border' : 'hover:bg-t-border/60'}`} onClick={() => patch(sel.id, { dash: s })}><span className="w-4 border-t-2 border-t-text" style={{ borderTopStyle: s === 'solid' ? 'solid' : s === 'dash' ? 'dashed' : 'dotted' }} /></button>)}
        <span className="mx-0.5 h-4 w-px bg-t-border" />
      </>}
      {TEXT_KINDS.includes(sel.kind) && <button type="button" className="rounded px-2 py-0.5 text-xs text-t-text hover:bg-t-border" onClick={() => editText(sel)}>Edit text</button>}
      <button type="button" aria-label={sel.locked ? 'Unlock drawing' : 'Lock drawing'} aria-pressed={sel.locked === true} title={sel.locked ? 'Unlock' : 'Lock'} className={smallBtn} onClick={() => patch(sel.id, { locked: !sel.locked })}>{sel.locked ? <Lock /> : <LockOpen />}</button>
      <button type="button" aria-label="Clone drawing" title="Clone (Ctrl+C, Ctrl+V)" className={smallBtn} onClick={() => clone(sel)}><Copy /></button>
      <button type="button" aria-label="Drawing settings" title="Settings (double-click)" className={smallBtn} onClick={() => setSettings(sel)}><Settings2 /></button>
      <button type="button" aria-label="Delete drawing" title="Delete (Del)" disabled={sel.locked} className={`${smallBtn} disabled:opacity-40`} onClick={() => remove(sel.id)}><Trash2 /></button>
    </div>}
    {pathActive && <button type="button" className="absolute bottom-10 left-1/2 z-20 -translate-x-1/2 rounded-full border border-t-border bg-t-panel px-4 py-1.5 text-xs font-medium text-t-text shadow-lg" onClick={() => finishPathRef.current()}>Done (Enter)</button>}
    {menu && <div data-draw-pop role="menu" aria-label="Chart drawing menu" className="absolute z-30 min-w-44 rounded-md border border-t-border bg-t-panel p-1 text-xs text-t-text shadow-xl" style={{ left: menu.x, top: menu.y }}>
      {menu.id && (() => { const d = listRef.current.find(v => v.id === menu.id); return d && <>
        <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { setSettings(d); setMenu(null); }}>Settings…</button>
        <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { clone(d); setMenu(null); }}>Clone</button>
        <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { patch(d.id, { locked: !d.locked }); setMenu(null); }}>{d.locked ? 'Unlock' : 'Lock'} this drawing</button>
        {!d.locked && <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { remove(d.id); setMenu(null); }}>Delete this drawing</button>}
        <div className="my-1 h-px bg-t-border" />
      </>; })()}
      <button type="button" role="menuitem" disabled={!count} className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border disabled:opacity-40" onClick={() => { setMenu(null); clearAll(); }}>Remove drawings</button>
      <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { setPrefs({ ...prefs, hidden: !prefs.hidden }); setMenu(null); }}>{prefs.hidden ? 'Show drawings' : 'Hide drawings'}</button>
      <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left hover:bg-t-border" onClick={() => { setPrefs({ ...prefs, locked: !prefs.locked }); setMenu(null); }}>{prefs.locked ? 'Unlock drawings' : 'Lock drawings'}</button>
    </div>}
    {textEdit && <input autoFocus aria-label="Note text" placeholder={textEdit.kind === 'callout' ? 'Optional label, Enter to save' : 'Type a note, Enter to save'} value={textEdit.value} maxLength={80}
      onChange={e => setTextEdit({ ...textEdit, value: e.target.value })}
      onKeyDown={e => { if (e.key === 'Enter') saveText(); else if (e.key === 'Escape') setTextEdit(null); e.stopPropagation(); }}
      onBlur={saveText}
      className="absolute z-30 h-7 w-52 rounded border border-t-border bg-t-panel px-2 text-xs text-t-text outline-hidden focus:border-t-text"
      style={{ left: textEdit.x, top: textEdit.y - 28 }} />}
  </>, portal);

  return <>{!mobile && rail}{overlays}{flyoutEl}
    <DrawingSettingsDialog drawing={settings} onClose={() => setSettings(null)} onSave={d => commit(listRef.current.map(v => v.id === d.id ? d : v))} fmt={p => primRef.current?.fmt(p) ?? String(p)} />
  </>;
}
