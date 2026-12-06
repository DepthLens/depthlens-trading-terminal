import type { TradeSource, LivePrice } from './live-price';
import { profileRowSize } from './tool-layout';
import { addTailTrade, isRecordedProfile } from './volume-profile-recorded';

export const PROFILE_RANGES = ['Visible','Today','Yesterday','Asia','London','New York','1h','4h','12h','24h','3d','Custom'] as const;
export type ProfileRange = typeof PROFILE_RANGES[number];
export const RANGE_LABEL: Record<ProfileRange,string> = { Visible:'Visible range', Today:'Today (00:00 UTC)', Yesterday:'Yesterday', Asia:'Asia session', London:'London session', 'New York':'New York session', '1h':'Last 1h', '4h':'Last 4h', '12h':'Last 12h', '24h':'Last 24h', '3d':'Last 3 days', Custom:'Custom' };
export type ProfileSettings = { range: ProfileRange; rows: 'Auto' | '50' | '100'; valueArea: number; split: boolean; position: 'right' | 'left'; opacity: number; customFrom: string; customTo: string; delta: boolean; naked: boolean };
export const PROFILE_KEY = 'depthlens.volume-profile.v1';
export const PROFILE_DEFAULT: ProfileSettings = { range: 'Visible', rows: 'Auto', valueArea: 70, split: true, position: 'right', opacity: .55, customFrom: '', customTo: '', delta: false, naked: false };
const isoOrEmpty = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : '';
export function restoreProfile(raw: string | null): ProfileSettings {
  try { const d = JSON.parse(raw ?? 'null'); return { range: (PROFILE_RANGES as readonly string[]).includes(d?.range) ? d.range : 'Visible', rows: ['Auto','50','100'].includes(d?.rows) ? d.rows : 'Auto', valueArea: Math.max(50, Math.min(90, Number(d?.valueArea) || 70)), split: d?.split !== false, position: d?.position === 'left' ? 'left' : 'right', opacity: Math.max(.1, Math.min(.9, Number(d?.opacity) || .55)), customFrom: isoOrEmpty(d?.customFrom), customTo: isoOrEmpty(d?.customTo), delta: d?.delta === true, naked: d?.naked === true }; } catch { return { ...PROFILE_DEFAULT }; }
}
const DAY = 86400000, HOUR = 3600000;
export const SESSIONS = { Asia: [0, 9], London: [7, 16], 'New York': [12, 21] } as const;
// Time window [from,to] in ms for a period. Sessions use the most recent one that has started (UTC hours).
export function periodRange(s: Pick<ProfileSettings,'range'|'customFrom'|'customTo'>, now: number, visible?: { from: number; to: number } | null): { from: number; to: number } {
  const today = Math.floor(now / DAY) * DAY;
  switch (s.range) {
    case 'Visible': return { from: visible?.from ?? now, to: visible?.to ?? now };
    case 'Today': return { from: today, to: now };
    case 'Yesterday': return { from: today - DAY, to: today };
    case 'Asia': case 'London': case 'New York': {
      const [a, b] = SESSIONS[s.range]; let start = today + a * HOUR;
      if (start > now) start -= DAY;
      return { from: start, to: Math.min(now, start + (b - a) * HOUR) };
    }
    case 'Custom': {
      const f = Date.parse(s.customFrom), t = Date.parse(s.customTo);
      if (!Number.isFinite(f) || !Number.isFinite(t) || t <= f) return { from: today, to: now };
      return { from: f, to: Math.min(t, now) };
    }
    default: return { from: now - ({ '1h': 1, '4h': 4, '12h': 12, '24h': 24, '3d': 72 } as const)[s.range] * HOUR, to: now };
  }
}
export type VolumeCandle = { time: number; low: number; high: number; volume: number; buy: number | null };
type LiveBucket = { time: number; price: number; volume: number; buy: number; receivedAt: number };
type ProfileDelta = { time: number; price: number; volume: number; buy: number };
type Entry = { listeners: Set<(trade: ProfileDelta) => void>; candles: VolumeCandle[]; live: Map<string,LiveBucket>; fetchedAt: number; baselineAt: number; pending?: Promise<void>; error: string };
const cache = new Map<string, Entry>();
let pausedUntil = 0;
function entry(source: TradeSource, symbol: string) { const key = `${source}:${symbol}`; let e = cache.get(key); if (!e) { e = { listeners: new Set(), candles: [], live: new Map(), fetchedAt: 0, baselineAt: 0, error: '' }; cache.set(key,e); } return e; }
export function subscribeProfileTrades(source: TradeSource, symbol: string, listener: (trade: ProfileDelta) => void) {
  const e = entry(source, symbol); e.listeners.add(listener); return () => { e.listeners.delete(listener); };
}
export function applyProfileDelta(rows: ProfileRow[], trade: ProfileDelta, from: number, to: number) {
  if (trade.time < from || trade.time > to || !rows.length) return 0;
  const first = rows[0]; if (!first) return 0;
  const row = rows[Math.floor((trade.price - first.low) / (first.high - first.low))];
  if (!row) return 0;
  row.volume += trade.volume; row.buy += trade.buy; row.sell += trade.volume - trade.buy;
  return trade.volume;
}
export function addProfileTrade(symbol: string, tick: LivePrice) {
  if (tick.source !== 'trade' || !tick.exchange || !tick.size || tick.size <= 0) return;
  // Recorded BTCUSDT history is Binance; only Binance live trades may extend it.
  if (tick.exchange === 'binance' && isRecordedProfile(symbol)) addTailTrade({ time: tick.time, price: tick.price, size: tick.size, buy: tick.side === 'Buy' ? tick.size : 0 }, symbol);
  const e = entry(tick.exchange,symbol), receivedAt = tick.receivedAt ?? Date.now();
  const time = Math.floor(tick.time / 60000) * 60000, key = `${time}:${tick.price}`, old=e.live.get(key);
  if(old) {old.volume+=tick.size;old.buy+=tick.side==='Buy'?tick.size:0;old.receivedAt=receivedAt;}
  else e.live.set(key,{ time, price: tick.price, volume: tick.size, buy: tick.side === 'Buy' ? tick.size : 0, receivedAt });
  for (const listener of e.listeners) listener({ time, price: tick.price, volume: tick.size, buy: tick.side === 'Buy' ? tick.size : 0 });
}
export async function loadProfile(source: TradeSource, symbol: string, now = Date.now()): Promise<void> {
  const e = entry(source,symbol);
  if (e.pending) return e.pending;
  if (now < pausedUntil) { e.error = 'Rate limited · retrying in 60s'; return; }
  if (e.fetchedAt && now - e.fetchedAt < 300000) return;
  e.pending = (async () => {
    try {
      const all: VolumeCandle[] = []; let end = now;
      // Record the baseline before requesting the current minute, so trades arriving during paging are retained.
      const baselineAt=Date.now();
      e.baselineAt=baselineAt;
      e.live.clear();
      for (let page = 0; page < 3; page++) {
        const url = source === 'binance' ? `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1m&limit=1500&endTime=${end}` : `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=1&limit=1000&end=${end}`;
        const r = await fetch(url);
        if (r.status === 429 || r.status === 418) { pausedUntil = Date.now() + 60000; throw new Error('Rate limited · retrying in 60s'); }
        if (!r.ok) throw new Error('Volume history unavailable');
        const body = await r.json(), list = source === 'binance' ? body : body?.result?.list;
        if (!Array.isArray(list) || (source === 'bybit' && body.retCode !== 0)) throw new Error('Volume history unavailable');
        const candles: VolumeCandle[] = list.map((k: string[]) => ({ time: Number(k[0]), low: Number(k[3]), high: Number(k[2]), volume: Number(k[5]), buy: source === 'binance' ? Number(k[9]) : null })).filter(c => Number.isFinite(c.time) && c.high >= c.low && c.volume >= 0);
        if (!candles.length) break;
        all.push(...candles); end = Math.min(...candles.map(c=>c.time)) - 1;
        if (end < now - 3 * 86400000) break;
      }
      e.candles = [...new Map(all.map(c=>[c.time,c])).values()].sort((a,b)=>a.time-b.time);
      // The open candle is a baseline. Never add trades already covered by this snapshot.
      e.fetchedAt = Date.now(); e.error = '';
    } catch (error) { e.error = error instanceof Error ? error.message : 'Volume history unavailable'; }
    finally { delete e.pending; }
  })();
  return e.pending;
}
export function profileData(source: TradeSource, symbol: string) {
  const e = entry(source,symbol), cutoff = Date.now() - 3*86400000;
  for (const [key,t] of e.live) if(t.time<cutoff) e.live.delete(key);
  return { candles: e.candles, live: [...e.live.values()], error: e.error, loading: Boolean(e.pending) };
}
export type ProfileRow = { low: number; high: number; volume: number; buy: number; sell: number; inArea: boolean };
// Add only new trade volume to already anchored bins; never change level prices during interaction.
export function updateProfileRows(rows: ProfileRow[], trades: { time: number; price: number; volume: number; buy: number }[], previous: Map<string,{volume:number;buy:number}>, from: number, to: number) {
  let added=0;
  for(const trade of trades){
    const key=`${trade.time}:${trade.price}`,old=previous.get(key);
    previous.set(key,{volume:trade.volume,buy:trade.buy});
    if(trade.time<from||trade.time>to)continue;
    const row=rows.find(r=>trade.price>=r.low&&trade.price<r.high);
    const volume=Math.max(0,trade.volume-(old?.volume??0)),buy=Math.max(0,trade.buy-(old?.buy??0));
    if(row&&volume){row.volume+=volume;row.buy+=buy;row.sell=Math.max(0,row.volume-row.buy);added+=volume;}
  }
  return added;
}
export function buildProfile(candles: VolumeCandle[], trades: Pick<LiveBucket,'time'|'price'|'volume'|'buy'>[], min: number, max: number, tick: number, settings: ProfileSettings, from: number, to: number, previousStep = 0) {
  const target = settings.rows === 'Auto' ? 60 : Number(settings.rows);
  const step = settings.rows==='Auto'?profileRowSize(max-min,tick,target,previousStep):Math.max(tick,Math.ceil((max-min)/target/tick)*tick);
  const base = Math.floor(min/step)*step, count = Math.min(102, Math.max(1,Math.ceil((max-base)/step)));
  const rows: ProfileRow[] = Array.from({length:count},(_,i)=>({low:base+i*step,high:base+(i+1)*step,volume:0,buy:0,sell:0,inArea:false}));
  for (const c of candles) {
    if(c.time<from || c.time>to || c.high<base || c.low>base+count*step) continue;
    const first = Math.floor(c.low/step), last = Math.floor(c.high/step), n = last-first+1;
    for(let i=Math.max(0,first-Math.round(base/step));i<=Math.min(count-1,last-Math.round(base/step));i++) { const r=rows[i]; if(!r)continue; r.volume+=c.volume/n; r.buy+=(c.buy??0)/n; }
  }
  for(const t of trades) { if(t.time<from || t.time>to)continue; const r=rows[Math.floor((t.price-base)/step)]; if(r){r.volume+=t.volume;r.buy+=t.buy;} }
  let poc=0, total=0;
  rows.forEach((r,i)=>{r.sell=Math.max(0,r.volume-r.buy);total+=r.volume;if(r.volume>(rows[poc]?.volume??0))poc=i;});
  let lower=poc,upper=poc, area=rows[poc]?.volume??0;
  while(area<total*settings.valueArea/100 && (lower>0 || upper<count-1)) {
    if(lower===0 || (upper<count-1 && (rows[upper+1]?.volume??0)>(rows[lower-1]?.volume??0))) {upper++;area+=rows[upper]?.volume??0;} else {lower--;area+=rows[lower]?.volume??0;}
  }
  rows.forEach((r,i)=>{r.inArea=i>=lower&&i<=upper;});
  return { rows,total,poc:base+(poc+.5)*step,vah:base+(upper+1)*step,val:base+lower*step,area,split:candles.some(c=>c.buy!==null),step };
}