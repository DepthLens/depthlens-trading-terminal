import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { livePriceStream, priceDiagnostics, type LivePrice, type PriceStatus, type SourceMode, type TradeSource } from '@/lib/live-price';
import { NATIVE } from '@/lib/chart-data';
import { formatPrice, type PriceSpec } from '@/lib/market-data';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { orderBook } from '@/lib/order-book';
import { addProfileTrade } from '@/lib/volume-profile';
import { addFootprintTrade } from '@/lib/footprint-store';
import { addWhaleTrade } from '@/lib/whale-store';
import { toolDemoEnabled } from '@/lib/tool-demo';
import { addCvdTrade, addCvdKline } from '@/lib/cvd-store';

const SOURCE_KEY = 'depthlens.source.v1';

export type TradeBridge = { latest: LivePrice | null; receive: ((tick: LivePrice) => void) | null; kline?: ((data: any) => void) | null; heat?: ((tick: LivePrice) => void) | null };
// The price source is always Auto: both exchanges are compared in the background and the faster one drives the price.
export function useSourceMode() {
  useEffect(() => { localStorage.removeItem(SOURCE_KEY); }, []);
  return ['auto' as SourceMode, (_next: SourceMode) => {}] as const;
}
const SOURCE_NAMES: Record<string, string> = { binance: 'Binance', bybit: 'Bybit', poll: 'Polling' };
export function LiveQuote({ symbol, minutes, spec, bridge, bookEnabled = false, profileEnabled = false, compact = false, mode: controlledMode, onSourceChange }: { symbol: string; minutes: number; spec: PriceSpec | undefined; bridge: MutableRefObject<TradeBridge>; bookEnabled?: boolean; profileEnabled?: boolean; compact?: boolean; mode?: SourceMode | null; onModeChange?: (next: SourceMode) => void; onSourceChange?: (source: TradeSource | 'poll') => void }) {
  const profileEnabledRef = useRef(profileEnabled); profileEnabledRef.current = profileEnabled;
  const sizeClass = compact ? 'text-sm' : 'text-lg';
  const sizeRef = useRef(sizeClass); sizeRef.current = sizeClass;
  const sourceChangeRef = useRef(onSourceChange); sourceChangeRef.current = onSourceChange;
  const [sourceName, setSourceName] = useState('');
  const priceRef = useRef<HTMLSpanElement>(null);
  const diagnosticsRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<TradeSource | 'poll'>('binance');
  const previousSymbol = useRef('');
  const specRef = useRef(spec); specRef.current = spec;
  const [status, setStatus] = useState<PriceStatus>('Offline');
  const [hovered, setHovered] = useState(false);
  const [silent, setSilent] = useState(false);
  useEffect(() => { if (status === 'Live') { setSilent(false); return; } const check = () => { const d = priceDiagnostics(sourceRef.current); setSilent(d.state === 'Open' && d.lastTradeAt === null); }; check(); const t = setInterval(check, 1000); return () => clearInterval(t); }, [status]);
  const shown = silent ? `No trades from ${sourceName || 'exchange'} yet` : status;
  const [ownMode] = useSourceMode();
  const mode = controlledMode !== undefined ? controlledMode : ownMode;
  useEffect(() => { orderBook.setEnabled(bookEnabled); }, [bookEnabled]);
  useEffect(() => {
    if (!mode) return;
    let frame = 0;
    if (previousSymbol.current !== symbol) {
      bridge.current.latest = null;
      if (priceRef.current) priceRef.current.textContent = '—';
      previousSymbol.current = symbol;
    }
    const stop = livePriceStream(symbol, tick => {
      // Every trade reaches the candle immediately; only painting waits for the frame.
      bridge.current.latest = tick;
      bridge.current.receive?.(tick);
      bridge.current.heat?.(tick);
      if (specRef.current && !toolDemoEnabled()) addWhaleTrade(symbol, tick, specRef.current.minMove);
      addCvdTrade(symbol, tick);
      if (profileEnabledRef.current) addProfileTrade(symbol, tick);
      if (specRef.current) addFootprintTrade(symbol, tick, specRef.current.minMove);
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        const tick = bridge.current.latest, el = priceRef.current, format = specRef.current;
        if (!tick || !el || !format) return;
        el.textContent = `${tick.direction > 0 ? '▲ ' : tick.direction < 0 ? '▼ ' : ''}${formatPrice(tick.price, format)}`;
        el.className = `${sizeRef.current} font-semibold ${tick.direction > 0 ? 'text-t-up' : tick.direction < 0 ? 'text-t-down' : 'text-t-text'}`;
        el.setAttribute('aria-label', tick.direction > 0 ? 'Price rising' : tick.direction < 0 ? 'Price falling' : 'Price unchanged');
        el.dataset['price'] = String(tick.price);
        el.dataset['exchange'] = tick.exchange ?? 'poll';
      });
    }, setStatus, NATIVE[minutes] ?? '1m', data => { if(sourceRef.current==='binance')addCvdKline(symbol,minutes,data);bridge.current.kline?.(data); }, source => { sourceRef.current = source; setSourceName(SOURCE_NAMES[source] ?? source); sourceChangeRef.current?.(source); orderBook.setActive(symbol, source === 'poll' ? null : source); }, mode);
    return () => { orderBook.setActive('', null); stop(); cancelAnimationFrame(frame); };
  }, [symbol, minutes, bridge, mode]);
  useEffect(() => {
    if (!hovered) return;
    let frame = 0;
    const render = () => {
      const d = priceDiagnostics(sourceRef.current), now = Date.now();
      if (diagnosticsRef.current) diagnosticsRef.current.textContent = [
        `Source: ${d.source}${mode === 'auto' ? ' (Auto)' : ''}`,
        `Latency: ${d.medianLatency === null ? '—' : `${Math.round(d.medianLatency)} ms`} (median of last 50, clock-corrected)`,
        `Last trade: ${d.lastTradeAt === null ? '—' : `${Math.max(0, now - d.lastTradeAt)} ms ago`}`,
        `Open sockets: ${d.openSockets}`,
        `Connected: ${d.connectedAt === null ? '—' : `${Math.floor((now - d.connectedAt) / 1000)} s`}`,
        `State: ${d.state}`,
        `Last error: ${d.lastError}`,
      ].join('\n');
      frame = requestAnimationFrame(render);
    };
    render(); return () => cancelAnimationFrame(frame);
  }, [hovered, mode]);
  return <>
    <span ref={priceRef} data-testid="live-price" className={`${sizeClass} font-semibold text-t-text`}>—</span>
    <TooltipProvider delayDuration={0}><Tooltip open={hovered} onOpenChange={setHovered}><TooltipTrigger asChild><span tabIndex={0} role="status" data-testid="price-status" aria-label="Price connection status" className={`flex items-center gap-1 ${compact ? 'shrink-0 text-xs' : 'text-[10px]'} ${status === 'Live' ? 'text-t-up' : status === 'Polling' || silent ? 'text-t-warning' : 'text-t-down'}`}><span aria-hidden="true" className={`${compact ? 'size-2' : 'size-1.5'} rounded-full bg-current`}/>{compact ? (sourceName || shown) : shown}</span></TooltipTrigger><TooltipContent className="border border-t-border bg-t-panel text-t-text"><div ref={diagnosticsRef} data-testid="price-diagnostics" className="whitespace-pre-line"/></TooltipContent></Tooltip></TooltipProvider>
  </>;
}
