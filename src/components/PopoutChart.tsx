// Standalone chart host for pop-out tool windows. Owns its own lightweight-charts chart with a visible candle
// series, its own kline history load and exactly ONE WebSocket (the source's kline stream). It never imports or
// touches the main chart internals; tools render on it through the same api shape as the main chart.
import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, CrosshairMode, LineStyle, type UTCTimestamp } from 'lightweight-charts';
import { aggregate, NATIVE, bybitHistoryRequestUrl, historyRequestUrl, mergeOlderBars, olderHistoryRequest, reachedHistoryStart, upsertBar, type Bar } from '@/lib/chart-data';
import type { TradeSource } from '@/lib/live-price';
import type { ProfileChart } from '@/components/VolumeProfile';
import { PricePressure } from '@/components/PricePressure';
import { PP_KEY, PP_DEFAULT, restorePressure, type PpSettings } from '@/lib/price-pressure';
import { PressureStrip } from './PressureStrip';
import { priceSpec } from '@/lib/market-data';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

// lightweight-charts cannot parse oklch(); resolve every theme token to rgb through a canvas, with a safe fallback
// so a missing or unparsable variable can never crash chart creation.
const FALLBACK: Record<string, string> = { '--t-muted': 'rgb(163,163,163)', '--t-border': 'rgb(42,42,42)', '--t-grid': 'rgba(255,255,255,0.06)', '--t-bg': 'rgb(0,0,0)', '--flow-up': 'rgb(38,166,154)', '--flow-down': 'rgb(239,83,80)', '--flow-poc': 'rgb(230,190,80)', '--flow-unsplit': 'rgb(40,170,190)', '--flow-value-area': 'rgb(60,140,200)' };
export function toColor(el: HTMLElement, name: string) {
  const fallback = FALLBACK[name] ?? 'rgb(163,163,163)';
  try {
    const raw = getComputedStyle(el).getPropertyValue(name).trim();
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!raw || !ctx) return fallback;
    ctx.fillStyle = '#010203'; ctx.fillStyle = raw;
    if (ctx.fillStyle === '#010203' && raw !== '#010203') return fallback;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r},${g},${b})`;
  } catch { return fallback; }
}

const bybitInterval = (minutes: number) => (minutes === 1440 ? 'D' : String(minutes));

async function loadKlines(symbol: string, minutes: number, source: TradeSource, signal: AbortSignal): Promise<{ raw: Bar[]; bars: Bar[] }> {
  if (source === 'bybit') {
    const native = NATIVE[minutes];
    const url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${bybitInterval(native ? minutes : 1)}&limit=1000`;
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error('History unavailable');
    const d = await r.json();
    const list: unknown[][] = d?.result?.list ?? [];
    if (!list.length) throw new Error('History unavailable');
    const bars = list.map(k => ({ time: Number(k[0]), open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) })).filter(b => Number.isFinite(b.close)).reverse();
    return { raw: bars, bars: native ? bars.slice() : aggregate(bars, minutes) };
  }
  const native = NATIVE[minutes];
  const r = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=${native ?? '1m'}&limit=${native ? 1000 : 1500}`, { signal });
  if (!r.ok) throw new Error('History unavailable');
  const data: unknown[][] = await r.json();
  if (!Array.isArray(data) || !data.length) throw new Error('History unavailable');
  const bars = data.map(k => ({ time: Number(k[0]), open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) })).filter(b => Number.isFinite(b.close));
  return { raw: bars, bars: native ? bars.slice() : aggregate(bars, minutes) };
}

export function PopoutChart({ symbol, minutes, source, theme, onStatus }: { symbol: string; minutes: number; source: TradeSource; theme: string; onStatus?: (s: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ProfileChart | null>(null);
  const [revision, setRevision] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [historyNote, setHistoryNote] = useState<'loading'|'start'|'error'|null>(null);
  const [settings, setSettings] = useState<PpSettings>({ ...PP_DEFAULT });
  useEffect(() => { setSettings(restorePressure(localStorage.getItem(PP_KEY))); }, []);
  const changeSettings = (next: PpSettings) => { setSettings(next); try { localStorage.setItem(PP_KEY, JSON.stringify(next)); } catch {} };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    onStatus?.('Connecting'); setPhase('loading');
    const text = toColor(el, '--t-muted'), grid = getComputedStyle(el).getPropertyValue('--t-grid').trim() || toColor(el, '--t-border'), border = toColor(el, '--t-border'), up = toColor(el, '--flow-up'), down = toColor(el, '--flow-down');
    const soft = theme !== 'light' && theme !== 'midnight' && theme !== 'ocean' ? getComputedStyle(el).getPropertyValue('--t-crosshair').trim() : text.replace('rgb(', 'rgba(').replace(')', ',0.75)'), labelBg = toColor(el, '--t-border');
    const line = { color: soft, width: 1 as const, style: LineStyle.Dashed, visible: true, labelVisible: true, labelBackgroundColor: labelBg };
    const chart = createChart(el, {
      autoSize: true,
      localization: { locale: 'en-US' },
      layout: { background: { color: 'transparent' }, textColor: text, panes: { enableResize: true, separatorColor: text, separatorHoverColor: theme !== 'light' && theme !== 'midnight' && theme !== 'ocean' ? text : toColor(el, '--flow-unsplit') } },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      crosshair: { mode: CrosshairMode.MagnetOHLC, vertLine: line, horzLine: line },
      rightPriceScale: { visible: true, borderColor: border, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: border, timeVisible: true, barSpacing: 8, rightOffset: 8 },
    });
    // Candles stay as the hidden time/price base for the formulas; pane 0 takes no visible space.
    const candles = chart.addSeries(CandlestickSeries, { visible: false, upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceLineVisible: false, lastValueVisible: false });
    const api: ProfileChart = { chart, series: candles, probes: new Set(), host: el, disposed: false, colors: { up, down, muted: text, poc: toColor(el, '--flow-poc'), unsplit: toColor(el, '--flow-unsplit'), valueArea: toColor(el, '--flow-value-area'), labelText: toColor(el, '--t-bg') } };
    candles.priceScale().applyOptions({ visible: false });
    const hidePane0 = () => { const p = chart.panes()[0]; if (p) { p.setStretchFactor(0.00001); try { p.setHeight(0); } catch {} } };
    hidePane0();
    chartRef.current = api;

    let stopped = false, ready = false, ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined, attempts = 0;
    const abort = new AbortController();
    // Price precision belongs to this popup's active exchange, independent of the main chart.
    const loadPrecision = async () => {
      try {
        const url = source === 'bybit' ? `https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${symbol}` : 'https://fapi.binance.com/fapi/v1/exchangeInfo';
        const r = await fetch(url, { signal: abort.signal });
        if (!r.ok) return;
        const d = await r.json();
        const m = source === 'bybit' ? d.result?.list?.[0] : d.symbols?.find((v: { symbol: string }) => v.symbol === symbol);
        if (!m || stopped) return;
        const tick = source === 'bybit' ? m.priceFilter?.tickSize : m.filters?.find((f: { filterType: string }) => f.filterType === 'PRICE_FILTER')?.tickSize;
        const spec = priceSpec({ symbol, pricePrecision: source === 'bybit' ? Number(m.priceScale) || 0 : m.pricePrecision, filters: [{ filterType: 'PRICE_FILTER', tickSize: tick }] });
        candles.applyOptions({ priceFormat: { type: 'price', ...spec } });
        el.dataset['precision'] = String(spec.precision);
      } catch {}
    };
    void loadPrecision();
    let latest: Bar | undefined, bars: Bar[] = [], rawBars: Bar[] = [];
    // Scroll-back paging, same rules as the main chart: one request at a time, only at the left edge, stop at start of history.
    let hasMore = true, loadingOlder = false, olderRetryAt = 0, note: 'loading'|'start'|'error'|null = null;
    let noteTimer: ReturnType<typeof setTimeout> | undefined, olderRetry: ReturnType<typeof setTimeout> | undefined;
    const showNote = (next: typeof note, hideAfter = 0) => {
      clearTimeout(noteTimer); note = next; setHistoryNote(next);
      if (hideAfter) noteTimer = setTimeout(() => { note = null; setHistoryNote(null); }, hideAfter);
    };
    setHistoryNote(null);
    const loadOlder = async () => {
      if (stopped || !ready || !hasMore || loadingOlder || Date.now() < olderRetryAt) return;
      const oldest = (NATIVE[minutes] ? bars[0] : rawBars[0])?.time;
      if (oldest === undefined) return;
      const req = olderHistoryRequest(oldest, minutes, source === 'bybit' ? 1000 : 1500);
      loadingOlder = true; showNote('loading');
      try {
        const r = await fetch(source === 'bybit' ? bybitHistoryRequestUrl(symbol, req) : historyRequestUrl(symbol, req), { signal: abort.signal });
        if (!r.ok) throw new Error('History unavailable');
        const d: any = await r.json();
        const rows: unknown = source === 'bybit' ? d?.result?.list : d;
        if (!Array.isArray(rows)) throw new Error('History unavailable');
        if (stopped) return;
        const older: Bar[] = rows.map((k: any) => ({ time: Number(k[0]), open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) })).filter(b => Number.isFinite(b.time) && Number.isFinite(b.close) && b.time < oldest);
        if (reachedHistoryStart(req, rows.length)) hasMore = false;
        const first = bars[0];
        if (older.length && first) {
          let prefix: Bar[], changed = false;
          if (NATIVE[minutes]) prefix = mergeOlderBars(older, []);
          else {
            rawBars = mergeOlderBars(older, rawBars);
            const full = aggregate(rawBars, minutes);
            prefix = full.filter(b => b.time < first.time);
            const boundary = full.find(b => b.time === first.time);
            if (boundary && latest && first.time < latest.time) { bars[0] = boundary; changed = true; }
          }
          if (prefix.length || changed) {
            bars = prefix.concat(bars);
            candles.setData(bars.map(b => ({ ...b, time: (b.time / 1000) as UTCTimestamp })));
            el.dataset['candles'] = String(bars.length);
          }
        }
        if (hasMore) showNote(null); else showNote('start', 4000);
      } catch {
        if (stopped) return;
        olderRetryAt = Date.now() + 10000; showNote('error', 4000);
        clearTimeout(olderRetry); olderRetry = setTimeout(checkEdge, 10000);
      } finally { loadingOlder = false; }
      if (!stopped && hasMore) checkEdge();
    };
    function checkEdge() {
      if (stopped || !ready) return;
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range || range.from >= 30) return;
      if (hasMore) void loadOlder(); else if (note !== 'start') showNote('start', 4000);
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(checkEdge);
    const applyBar = (b: Bar) => {
      if (stopped || !ready || !Number.isFinite(b.close)) return;
      latest = b;
      upsertBar(bars, b);
      candles.update({ ...b, time: (b.time / 1000) as UTCTimestamp });
      el.dataset['lastClose'] = String(b.close);
      el.dataset['liveUpdates'] = String(Number(el.dataset['liveUpdates'] ?? 0) + 1);
    };
    // Exactly one WebSocket: the source's kline stream for this symbol and timeframe.
    const connect = () => {
      if (stopped || (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN))) return;
      const lower = symbol.toLowerCase();
      const native = NATIVE[minutes];
      if (source === 'bybit') {
        ws = new WebSocket('wss://stream.bybit.com/v5/public/linear');
        ws.onopen = () => { attempts = 0; onStatus?.('Live'); ws?.send(JSON.stringify({ op: 'subscribe', args: [`kline.${bybitInterval(native ? minutes : 1)}.${symbol}`] })); };
        ws.onmessage = ev => {
          try {
            const m = JSON.parse(String(ev.data));
            if (typeof m?.topic === 'string' && m.topic.startsWith('kline.') && Array.isArray(m.data)) {
              for (const k of m.data) {
                const b: Bar = { time: Number(k.start), open: Number(k.open), high: Number(k.high), low: Number(k.low), close: Number(k.close) };
                if (native) applyBar(b);
                else if (ready && latest) { const t = Math.floor(b.time / (minutes * 60000)) * minutes * 60000; if (t === latest.time) applyBar({ time: t, open: latest.open, high: Math.max(latest.high, b.high), low: Math.min(latest.low, b.low), close: b.close }); else if (t > latest.time) applyBar({ time: t, open: b.open, high: b.high, low: b.low, close: b.close }); }
              }
            }
          } catch {}
        };
      } else {
        ws = new WebSocket(`wss://fstream.binance.com/market/ws/${lower}@kline_${native ?? '1m'}`);
        ws.onopen = () => { attempts = 0; onStatus?.('Live'); };
        ws.onmessage = ev => {
          try {
            const m = JSON.parse(String(ev.data));
            const k = m?.data?.k ?? m?.k;
            if (!k) return;
            const b: Bar = { time: Number(k.t), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c) };
            if (native) applyBar(b);
            else if (ready && latest) { const t = Math.floor(b.time / (minutes * 60000)) * minutes * 60000; if (t === latest.time) applyBar({ time: t, open: latest.open, high: Math.max(latest.high, b.high), low: Math.min(latest.low, b.low), close: b.close }); else if (t > latest.time) applyBar({ time: t, open: b.open, high: b.high, low: b.low, close: b.close }); }
          } catch {}
        };
      }
      ws.onclose = () => { ws = null; if (!stopped) { onStatus?.('Reconnecting'); retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempts++) + Math.random() * 250); } };
      ws.onerror = () => ws?.close();
    };
    const load = async () => {
      try {
        const loaded = await loadKlines(symbol, minutes, source, abort.signal);
        if (stopped) return;
        rawBars = loaded.raw; bars = loaded.bars;
        latest = bars.at(-1);
        candles.setData(bars.map(b => ({ ...b, time: (b.time / 1000) as UTCTimestamp })));
        el.dataset['candles'] = String(bars.length);
        el.dataset['lastClose'] = String(latest?.close ?? '');
        ready = true;
        chart.timeScale().scrollToRealTime();
        onStatus?.('Live');
        setPhase('ready'); setRevision(v => v + 1);
        connect();
        checkEdge();
      } catch {
        if (stopped) return;
        onStatus?.('History unavailable'); setPhase('error');
      }
    };
    void load();
    return () => { stopped = true; api.disposed = true; abort.abort(); clearTimeout(retry); clearTimeout(noteTimer); clearTimeout(olderRetry); chart.timeScale().unsubscribeVisibleLogicalRangeChange(checkEdge); const s = ws; ws = null; s?.close(); chartRef.current = null; chart.remove(); };
  }, [symbol, minutes, source, theme, attempt]);

  const zoom = (factor: number) => {
    const scale = chartRef.current?.chart.timeScale(), range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return;
    const width = Math.max(10, Math.min(2000, (range.to - range.from) * factor)), mid = (range.to + range.from) / 2;
    scale.setVisibleLogicalRange({ from: mid - width / 2, to: mid + width / 2 });
  };
  const reset = () => { const chart = chartRef.current?.chart; if (!chart) return; chart.timeScale().applyOptions({ barSpacing: 8, rightOffset: 8 }); chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().scrollToRealTime(); };
  const btn = 'flex size-8 items-center justify-center rounded text-t-text hover:bg-t-border [&_svg]:size-4';
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="popout-chart">
      <div ref={ref} data-testid="popup-candles" className="min-h-0 flex-1" />
      {phase === 'ready' && chartRef.current && <PopupSections key={revision} chartRef={chartRef} hostRef={ref} symbol={symbol} minutes={minutes} settings={settings} onChange={changeSettings} revision={revision} />}
      {phase === 'ready' && <div data-testid="chart-dock" className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 gap-1 rounded-md border border-t-border bg-t-panel/95 p-1">
        <button type="button" className={btn} aria-label="Zoom In" title="Zoom In" onClick={() => zoom(0.75)}><ZoomIn /></button>
        <button type="button" className={btn} aria-label="Zoom Out" title="Zoom Out" onClick={() => zoom(1.3333)}><ZoomOut /></button>
        <button type="button" className={btn} aria-label="Reload" title="Reload — latest candle and default zoom" onClick={reset}><RotateCcw /></button>
      </div>}
      {phase === 'ready' && historyNote && <span role="status" data-testid="history-note" className="pointer-events-none absolute left-3 top-3 z-10 rounded border border-t-border bg-t-panel/90 px-2 py-1 text-[11px] text-t-muted">{historyNote === 'loading' ? 'Loading older candles…' : historyNote === 'start' ? 'Start of available history reached' : 'Couldn’t load older candles · retrying'}</span>}
      {phase === 'loading' && <div role="status" className="absolute inset-0 z-20 flex items-center justify-center bg-t-bg text-sm text-t-muted">Loading candles...</div>}
      {phase === 'error' && <div role="alert" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-t-bg text-sm"><span className="text-t-down">Could not load candles for {symbol}.</span><button type="button" onClick={() => setAttempt(v => v + 1)} className="rounded border border-t-border bg-t-panel px-3 py-1.5 text-t-text hover:bg-t-border">Retry</button></div>}
    </div>
  );
}

function PopupSections({ chartRef, hostRef, symbol, minutes, settings, onChange, revision }: { chartRef: React.MutableRefObject<ProfileChart | null>; hostRef: React.MutableRefObject<HTMLDivElement | null>; symbol: string; minutes: number; settings: PpSettings; onChange: (s: PpSettings) => void; revision: number }) {
  return <>
    <PressureStrip chartRef={chartRef} symbol={symbol} minutes={minutes} />
    <PricePressure chartRef={chartRef} hostRef={hostRef} symbol={symbol} minutes={minutes} settings={settings} onChange={onChange} mobile={false} revision={revision} cvd={false} floating />
  </>;
}
