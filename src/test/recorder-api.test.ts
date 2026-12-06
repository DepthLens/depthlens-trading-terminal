import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));
const URL_BASE = 'https://recorder.test';
const recordedPairs = ['BTCUSDT', 'ETHUSDT', 'XAUUSDT', 'XAGUSDT'];
const H = 3600000, T = Math.floor((Date.now() - 86400000) / (6 * H)) * 6 * H;
let calls: { url: URL; init: RequestInit | undefined }[];
let token = 'test-access-token';
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); token = 'test-access-token'; calls = [];
  vi.stubEnv('VITE_RECORDER_URL', URL_BASE);
  auth.getSession.mockImplementation(async () => ({ data: { session: { access_token: token, user: { id: 'reader' } } }, error: null }));
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input)); calls.push({ url, init });
    const symbol = url.searchParams.get('symbol') ?? '', value = recordedPairs.indexOf(symbol) + 1;
    const kind = url.pathname.split('/').at(-1);
    const snapshot = { ts: new Date(T).toISOString(), source: 'binance', mid: value * 100, step: 1, base: 90, bids: [100], asks: [200] };
    const body = kind === 'pairs' ? { pairs: recordedPairs } : kind === 'heatmap' ? [snapshot] : kind === 'status' ? { retention: { first: new Date(T).toISOString() } } : kind === 'profile' ? { first: new Date(T).toISOString(), cutoff: new Date(T + H).toISOString(), levels: [[value * 100, value, 1]] } : { first: new Date(T).toISOString(), cutoff: new Date(T + H).toISOString(), minutes: kind === 'cvd' ? [[T, value, 1, value * 100, 100]] : [[T, [[200, value, 1]]]] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('recorder transport and pair discovery', () => {
  it('discovers pairs once and sends a fresh bearer token on every request', async () => {
    const api = await import('@/lib/recorder-api');
    await Promise.all([api.ensureRecordedPairs(), api.ensureRecordedPairs()]);
    expect(calls.filter(c => c.url.pathname.endsWith('/pairs'))).toHaveLength(1);
    expect(recordedPairs.every(api.isRecordedSymbol)).toBe(true);
    token = 'refreshed-test-token'; await api.recorderRead('cvd', 'ETHUSDT', { from: T, to: T + H });
    expect(calls.at(-1)?.init?.headers).toEqual({ Authorization: 'Bearer refreshed-test-token' });
  });
  it('unrecorded pairs never request history, even on repeated attempts', async () => {
    const api = await import('@/lib/recorder-api');
    for (let i = 0; i < 5; i++) await expect(api.recorderRead('heatmap', 'NOTSTOREDUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(1); expect(api.isRecordedSymbol('NOTSTOREDUSDT')).toBe(false);
  });
  it('signed-out visitors make no API requests', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const api = await import('@/lib/recorder-api');
    await api.ensureRecordedPairs(); await expect(api.recorderRead('cvd', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(0);
  });
  it('an unset service address makes no network requests', async () => {
    vi.stubEnv('VITE_RECORDER_URL', ''); const api = await import('@/lib/recorder-api');
    await api.ensureRecordedPairs(); await expect(api.recorderRead('profile', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(0);
  });
  it('an unreachable discovery endpoint is attempted once, never in a retry loop', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline')); vi.stubGlobal('fetch', fetcher);
    const api = await import('@/lib/recorder-api');
    for (let i = 0; i < 10; i++) await api.ensureRecordedPairs();
    expect(fetcher).toHaveBeenCalledTimes(1); expect(api.isRecordedSymbol('BTCUSDT')).toBe(false);
  });
  it('a history error disables that pair without breaking other pairs or retrying', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 502 })); vi.stubGlobal('fetch', fetcher);
    for (let i = 0; i < 10; i++) await expect(api.recorderRead('cvd', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1); expect(api.isRecordedSymbol('ETHUSDT')).toBe(true);
  });
  it('requests abort when the final owner leaves a pair, but not while another tool owns it', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    let signal: AbortSignal | null = null;
    vi.stubGlobal('fetch', vi.fn((_input: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
      signal = init.signal ?? null; signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })));
    const off1 = api.retainRecordedSymbol('BTCUSDT'), off2 = api.retainRecordedSymbol('BTCUSDT');
    const job = api.recorderRead('cvd', 'BTCUSDT').catch(() => null);
    await vi.waitFor(() => expect(signal).not.toBeNull());
    off1(); expect((signal as AbortSignal | null)?.aborted).toBe(false);
    off2(); await job; expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect(api.isRecordedSymbol('BTCUSDT')).toBe(true);
  });
  it('leaving a pair while session hydration is pending prevents a late history request', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    const before = calls.length, release = api.retainRecordedSymbol('BTCUSDT');
    let resume: (() => void) | undefined;
    auth.getSession.mockImplementationOnce(() => new Promise(resolve => {
      resume = () => resolve({ data: { session: { access_token: token, user: { id: 'reader' } } }, error: null });
    }));
    const job = api.recorderRead('cvd', 'BTCUSDT').catch(() => null);
    await vi.waitFor(() => expect(resume).toBeDefined());
    release(); resume?.(); await job;
    expect(calls).toHaveLength(before);
  });
});
describe('four readers across multiple recorded pairs', () => {
  it.each(recordedPairs)('%s loads all tools with unchanged page/bin parameters', async symbol => {
    const heat = await import('@/lib/heatmap-recorded'), fp = await import('@/lib/footprint-recorded'), cvd = await import('@/lib/cvd-recorded'), vp = await import('@/lib/volume-profile-recorded');
    const value = recordedPairs.indexOf(symbol) + 1;
    await heat.loadRecordedPage(5, Math.floor(T / 5000000), symbol);
    expect(heat.peekRecordedPage(5, Math.floor(T / 5000000), Date.now(), symbol)?.[0]?.mid).toBe(value * 100);
    const footprint = await fp.loadPage(.1, 5, T / H, symbol);
    expect(footprint.minutes.get(T)?.[0]?.[1]).toBe(value);
    const delta = await cvd.loadCvdPage(T / (6 * H), symbol);
    expect(delta.minutes.get(T)?.[0]).toBe(value);
    const profile = await vp.loadTradeProfile(T, T + 3 * H, .1, symbol);
    expect(profile.levels[0]?.[1]).toBe(value);
    expect(calls.every(c => (c.init?.headers as Record<string, string>)['Authorization'] === 'Bearer test-access-token')).toBe(true);
    const f = calls.find(c => c.url.pathname.endsWith('/footprint'))?.url;
    expect(f?.searchParams.get('bin')).toBe('0.5'); expect(Number(f?.searchParams.get('to')) - Number(f?.searchParams.get('from'))).toBe(H);
    const c = calls.find(c => c.url.pathname.endsWith('/cvd'))?.url;
    expect(Number(c?.searchParams.get('to')) - Number(c?.searchParams.get('from'))).toBe(6 * H);
    const h = calls.find(c => c.url.pathname.endsWith('/heatmap'))?.url;
    expect(h?.searchParams.get('limit')).toBe('1000'); expect(h?.searchParams.get('offset')).toBe('0');
  });
  it('all page caches and profile trade tails stay isolated across pair switches', async () => {
    const heat = await import('@/lib/heatmap-recorded'), fp = await import('@/lib/footprint-recorded'), cvd = await import('@/lib/cvd-recorded'), vp = await import('@/lib/volume-profile-recorded');
    const hi = Math.floor(T / 5000000);
    for (const symbol of recordedPairs) { await heat.loadRecordedPage(5, hi, symbol); await fp.loadPage(.1, 5, T / H, symbol); await cvd.loadCvdPage(T / (6 * H), symbol); }
    for (const [i, symbol] of recordedPairs.entries()) {
      expect(heat.peekRecordedPage(5, hi, Date.now(), symbol)?.[0]?.mid).toBe((i + 1) * 100);
      expect(fp.peekPage(5, T / H, symbol)?.minutes.get(T)?.[0]?.[1]).toBe(i + 1);
      expect(cvd.peekCvdPage(T / (6 * H), symbol)?.minutes.get(T)?.[0]).toBe(i + 1);
    }
    vp.addTailTrade({ time: Date.now(), price: 100, size: 2, buy: 2 }, 'BTCUSDT');
    expect(vp.tailAfter(0, Infinity, 'ETHUSDT')).toHaveLength(0);
    expect(vp.tailAfter(0, Infinity, 'BTCUSDT')).toHaveLength(1);
    const before = calls.length;
    await fp.ensurePages(.1, 5, [T / H], 'BTCUSDT'); await cvd.ensureCvdPages([T / (6 * H)], 'BTCUSDT');
    expect(calls).toHaveLength(before);
  });
});
