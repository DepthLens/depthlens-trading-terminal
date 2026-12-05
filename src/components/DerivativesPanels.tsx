import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { premiumIndexUrl, fundingHistoryUrl, openInterestUrl, oiHistoryUrl, parsePremium, parseFundingHistory, parseOiHistory, formatRate, payer, premium, countdown, oiChange, compactUsd, compactNum, OI_PERIODS, type FundingNow, type FundingPoint, type OiPoint, type OiPeriod } from '@/lib/derivatives-data';

const OI_PERIOD_KEY = 'depthlens.oi.period';
const getJson = async (url: string, signal: AbortSignal) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const tone = (v: number) => v > 0 ? 'var(--t-up, #22c55e)' : v < 0 ? 'var(--t-down, #ef4444)' : 'inherit';
const fmtPrice = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: v >= 100 ? 2 : 6 });
const pct = (v: number | null) => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

function Card({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId: string }) {
  return <div data-testid={testId} className="pointer-events-auto w-full border border-white/10 bg-[color-mix(in_srgb,var(--t-panel,#0b1220)_92%,transparent)] text-[11px] text-white/80 shadow-lg backdrop-blur-sm">
    <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1.5"><span className="text-[10px] font-semibold uppercase tracking-wider text-white/60">{title}</span><button aria-label={`Close ${title}`} onClick={onClose} className="grid h-6 w-6 place-items-center text-white/50 hover:text-white"><X size={13}/></button></div>
    <div className="px-2.5 py-2">{children}</div>
  </div>;
}
const Row = ({ k, v, color }: { k: string; v: string; color?: string | undefined }) => <div className="flex justify-between gap-3 py-0.5"><span className="text-white/45">{k}</span><span className="font-mono tabular-nums" style={color ? { color } : undefined}>{v}</span></div>;

function FundingCard({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const [now, setNow] = useState<FundingNow | null>(null);
  const [hist, setHist] = useState<FundingPoint[]>([]);
  const [err, setErr] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    const live = () => getJson(premiumIndexUrl(symbol), ac.signal).then(d => { setNow(parsePremium(d)); setErr(false); }).catch(e => { if (!ac.signal.aborted) setErr(true); void e; });
    const history = () => getJson(fundingHistoryUrl(symbol), ac.signal).then(d => setHist(parseFundingHistory(d))).catch(() => {});
    live(); history();
    const a = setInterval(live, 3000), b = setInterval(history, 300_000), c = setInterval(() => tick(t => t + 1), 1000);
    return () => { ac.abort(); clearInterval(a); clearInterval(b); clearInterval(c); };
  }, [symbol]);
  const pr = now ? premium(now.mark, now.index) : null;
  return <Card title="Funding Rate" onClose={onClose} testId="funding-panel">
    {!now ? <div className="py-2 text-white/45">{err ? 'Funding data unavailable for this pair' : 'Loading…'}</div> : <>
      <div className="flex items-baseline justify-between"><span className="font-mono text-base font-semibold tabular-nums" style={{ color: tone(now.rate) }}>{formatRate(now.rate)}</span><span className="text-white/50">{payer(now.rate)}</span></div>
      <Row k="Next funding" v={countdown(now.nextTime - Date.now())}/>
      <Row k="Mark price" v={fmtPrice(now.mark)}/>
      <Row k="Index price" v={fmtPrice(now.index)}/>
      {pr && <Row k="Premium" v={`${pr.diff >= 0 ? '+' : ''}${fmtPrice(pr.diff)} (${pct(pr.pct)})`} color={tone(pr.diff)}/>}
      {hist.length > 0 && <div className="mt-1.5 border-t border-white/10 pt-1.5"><div className="mb-0.5 text-[10px] uppercase tracking-wider text-white/40">Last {hist.length} periods</div>
        {hist.map(h => <Row key={h.time} k={new Date(h.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} v={formatRate(h.rate)} color={tone(h.rate)}/>)}</div>}
    </>}
  </Card>;
}

function Spark({ data }: { data: OiPoint[] }) {
  if (data.length < 2) return null;
  const w = 240, h = 56, vals = data.map(d => d.contracts), min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${h - 2 - ((d.contracts - min) / span) * (h - 4)}`).join(' ');
  const up = vals[vals.length - 1]! >= vals[0]!;
  return <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-1.5 h-14 w-full" aria-label="Open interest history"><polyline points={pts} fill="none" stroke={up ? 'var(--t-up, #22c55e)' : 'var(--t-down, #ef4444)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/></svg>;
}

function OiCard({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const [period, setPeriod] = useState<OiPeriod>(() => { try { const v = localStorage.getItem(OI_PERIOD_KEY); return (OI_PERIODS as readonly string[]).includes(v ?? '') ? v as OiPeriod : '5m'; } catch { return '5m'; } });
  const [current, setCurrent] = useState<{ contracts: number; time: number } | null>(null);
  const [hist, setHist] = useState<OiPoint[]>([]);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    const poll = () => getJson(openInterestUrl(symbol), ac.signal).then(d => { const c = Number(d?.openInterest); if (Number.isFinite(c)) { setCurrent({ contracts: c, time: Number(d?.time) || Date.now() }); setErr(false); } }).catch(() => { if (!ac.signal.aborted) setErr(true); });
    poll(); const a = setInterval(poll, 15_000);
    return () => { ac.abort(); clearInterval(a); };
  }, [symbol]);
  useEffect(() => {
    const ac = new AbortController();
    const load = () => getJson(oiHistoryUrl(symbol, period), ac.signal).then(d => setHist(parseOiHistory(d))).catch(() => {});
    load(); const a = setInterval(load, 60_000);
    return () => { ac.abort(); clearInterval(a); };
  }, [symbol, period]);
  const pick = (p: OiPeriod) => { setPeriod(p); try { localStorage.setItem(OI_PERIOD_KEY, p); } catch { /* storage unavailable */ } };
  const last = hist[hist.length - 1];
  const priceRef = last && last.contracts ? last.usd / last.contracts : 0;
  const t = current?.time ?? Date.now();
  const ch1 = current ? oiChange(hist, current.contracts, t, 3_600_000) : null, ch24 = current ? oiChange(hist, current.contracts, t, 86_400_000) : null;
  const base = symbol.replace(/USDT$/, '');
  return <Card title="Open Interest" onClose={onClose} testId="oi-panel">
    {!current ? <div className="py-2 text-white/45">{err ? 'Open interest unavailable for this pair' : 'Loading…'}</div> : <>
      <div className="flex items-baseline justify-between"><span className="font-mono text-base font-semibold tabular-nums">{priceRef ? compactUsd(current.contracts * priceRef) : '—'}</span><span className="font-mono tabular-nums text-white/55">{compactNum(current.contracts)} {base}</span></div>
      <Row k="1h change" v={pct(ch1)} color={ch1 == null ? undefined : tone(ch1)}/>
      <Row k="24h change" v={pct(ch24)} color={ch24 == null ? undefined : tone(ch24)}/>
    </>}
    <div className="mt-1.5 flex gap-1">{OI_PERIODS.map(p => <button key={p} onClick={() => pick(p)} className={`h-7 flex-1 border text-[10px] ${p === period ? 'border-[var(--t-accent,#eab308)] text-white' : 'border-white/10 text-white/50 hover:text-white'}`}>{p}</button>)}</div>
    <Spark data={hist}/>
  </Card>;
}

export function DerivativesPanels({ symbol, funding, openInterest, mobile, onClose }: { symbol: string; funding: boolean; openInterest: boolean; mobile: boolean; onClose: (id: 'Funding Rate' | 'Open Interest') => void }) {
  return <div className={`pointer-events-none absolute z-20 flex flex-col gap-2 ${mobile ? 'left-2 right-2 top-2 max-h-[60%] overflow-auto' : 'right-16 top-10 w-64'}`}>
    {funding && <FundingCard symbol={symbol} onClose={() => onClose('Funding Rate')}/>}
    {openInterest && <OiCard symbol={symbol} onClose={() => onClose('Open Interest')}/>}
  </div>;
}
