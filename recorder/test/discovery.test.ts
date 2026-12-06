import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHistoryApi } from '../src/api.js';
import { encodeHour, objectKey, hourOf } from '../src/archive.js';
import { HistorySource } from '../src/history-source.js';
import type { ObjectStore } from '../src/storage.js';
import type { RecordedSnapshot } from '../src/snapshot.js';
const NOW = Date.UTC(2026, 11, 6, 12, 30), H = hourOf(NOW), FIRST = H - 2 * 3600000 + 5000;
const ORIGIN = 'http://localhost:8080';
const symbols = new Set(['BTCUSDT', 'XAUUSDT', 'XAGUSDT']);
const files = new Map<string, Buffer>();
let lists = 0, srv: Server, base = '';
const snap = (t: number): RecordedSnapshot => ({ ts: new Date(t).toISOString(), source: 'binance', mid: 100, step: 1, base: 25, bids: [10], asks: [20] });
const store: ObjectStore = { put: async (k,b) => { files.set(k,b); }, get: async k => files.get(k) ?? null, deleteMany: async () => {}, list: async function* (prefix) { lists++; for (const k of files.keys()) if (k.startsWith(prefix)) yield k; } };
const memory = [snap(NOW - 10000), snap(NOW - 5000)];
beforeAll(async () => {
  for (const s of symbols) files.set(objectKey('depthlens', s, FIRST), await encodeHour([snap(FIRST)]));
  const source = new HistorySource(store,'depthlens',{ buffered: (_s,h) => h === H ? memory.slice() : [], pending: () => [] }, { now: () => NOW });
  const api = createHistoryApi({ source, symbols: () => symbols, origins: [ORIGIN], verify: async token => token === 'fixture' ? { ok: true, sub: 'reader' } : { ok: false, reason: 'invalid' }, maxRangeMs: 86400000, now: () => NOW });
  srv = createServer((req,res) => { if (!api(req,res)) res.writeHead(404).end(); });
  await new Promise<void>(r => srv.listen(0,r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>(r => srv.close(() => r())));
const get = (path: string) => fetch(base + path, { headers: { authorization: 'Bearer fixture', origin: ORIGIN } });
describe('authenticated discovery and range status', () => {
  it('reports active service symbols, not a copied frontend list', async () => {
    const res = await get('/api/history/pairs'); expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pairs: [...symbols] });
    symbols.add('ETHUSDT'); expect((await (await get('/api/history/pairs')).json()).pairs).toContain('ETHUSDT'); symbols.delete('ETHUSDT');
  });
  it.each(['BTCUSDT','XAUUSDT','XAGUSDT'])('%s status combines exact oldest stored time and newest in-memory time without consuming buffers', async symbol => {
    const res = await get(`/api/history/status?symbol=${symbol}`); expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.retention.first).toBe(new Date(FIRST).toISOString()); expect(body.retention.last).toBe(new Date(NOW - 5000).toISOString());
    expect(body.recorder.lastHour).toBe(2); expect(memory).toHaveLength(2);
    const before = lists; await get(`/api/history/status?symbol=${symbol}`); expect(lists).toBe(before);
  });
  it('missing/invalid tokens, unrecorded symbols and forbidden origins are rejected', async () => {
    expect((await fetch(base+'/api/history/pairs')).status).toBe(401);
    expect((await fetch(base+'/api/history/status?symbol=BTCUSDT',{ headers: { authorization:'Bearer bad', origin:ORIGIN } })).status).toBe(401);
    expect((await get('/api/history/status?symbol=NOPEUSDT')).status).toBe(400);
    expect((await fetch(base+'/api/history/pairs',{ headers:{ authorization:'Bearer fixture',origin:'https://forbidden.test' } })).status).toBe(403);
  });
});
