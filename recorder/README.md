# DepthLens recorder

A standalone service that records Binance USD-M futures order books and trades for 20 pairs and archives
them to Cloudflare R2. It is **not** part of the web app: the web app never imports it, builds it or bundles it,
and this folder deploys on its own (Railway, Docker).

## What it records

- **Pairs:** a fixed list of 20 — BTCUSDT, ETHUSDT, SOLUSDT, ZECUSDT, XRPUSDT, HYPEUSDT, DOGEUSDT, BNBUSDT,
  NEARUSDT, SUIUSDT, MNTUSDT, ADAUSDT, STRKUSDT, ENAUSDT, 1000PEPEUSDT, LINKUSDT, UNIUSDT, WLDUSDT, XAUUSDT, XAGUSDT.
  Set the optional `RECORD_PAIRS` variable (comma-separated) to record a different list instead. The set is read
  once at start-up and never changes while the service runs; nothing is chosen by volume. A listed symbol that
  Binance USD-M does not currently trade is logged as a warning and skipped; the rest keep recording.
- **Every 5 seconds, per pair**, one snapshot in the exact shape the web app's recorded history already reads
  (`RecordedSnapshot` in `src/lib/heatmap-recorded.ts`):

  | field | meaning |
  | --- | --- |
  | `ts` | ISO time of the slot start (UTC, multiple of 5 s) |
  | `source` | `"binance"` |
  | `mid` | (best bid + best ask) / 2 when the slot started |
  | `step`, `base` | price grid: 150 rows, row *i* covers `[base + i*step, base + (i+1)*step)`; `step` is a 1/2/5×10ⁿ near 0.015 % of mid, `base` sits 75 rows below the mid row |
  | `bids`, `asks` | 150 numbers each: resting USDT notional (price × quantity) per row |
  | `trade_levels` | `[price, buy volume, sell volume, trade count, second 0–4]` per price per second (coin volumes) |
  | `high`, `low`, `close` | trade prices during the 5 s (`null` when there were no trades) |
  | `price_points` | `[second, last price in that second]` |

  A slot with trades but no synced book is written like the database's price-only rows (empty `bids`/`asks`,
  `step` 1, `base` = `mid` = last price).

## Storage layout

One gzipped JSON array of snapshots per pair per UTC hour, written once when the hour closes:

```
{R2_PREFIX}/{SYMBOL}/{YYYY-MM-DD}/{HH}.json.gz      e.g. depthlens/BTCUSDT/2026-12-05/13.json.gz
```

That is 20 × 24 = 480 writes a day, never one object per snapshot. Objects are stored with
`Content-Type: application/gzip`; decompress them yourself (e.g. `DecompressionStream('gzip')` in a browser).

## Retention

Once a day at 01:00 UTC (and once a minute after start-up) every stored day older than ten UTC days is deleted,
per pair: ten days including today are kept, so on day eleven day one goes. Each deleted day is logged with its
pair and object count. Only files matching the layout above, under `R2_PREFIX`, are ever touched.

## Reliability

- Each pair has its own depth socket (`@depth@100ms`, Binance `/public` stream) and trade socket (`@aggTrade`,
  `/market` stream). Dropped sockets reconnect with exponential backoff (1 s → 30 s, jittered); a ping every
  15 s kills half-open connections.
- The local book follows Binance's sync rules (buffer, REST snapshot, `U ≤ lastUpdateId ≤ u`, then `pu` = previous
  `u`). Any sequence break discards the book and resyncs from a fresh snapshot.
- Trades are checked by aggTrade ID. After a reconnect, missed trades are fetched from REST and placed in their
  original 5 s slots before live trades resume; slots are held up to 2 minutes while that happens.
- A failed R2 upload is kept in memory and retried (2 s doubling to 5 min) while recording continues.
- On shutdown (`SIGTERM`, e.g. a redeploy) the open hour of every pair is written. If a file for that hour
  already exists, the stored snapshots are merged in rather than overwritten.
- Binance REST use stays under half the request-weight limit and pauses on HTTP 429/418.

## Health

`GET /health` (also `/`) returns JSON with, per pair: socket states, whether the book is synced, the last
snapshot time and when it was written, reconnect/resync counters, recovered and lost trades; plus pending uploads,
open hours, the current pair set and the last retention run. It answers 200 while starting (3 min) or while any
pair produced a snapshot in the last minute, otherwise 503.

## Read API (recorded history for the web app)

The same server that answers `/health` also serves recorded history. All four endpoints take `symbol` (one of the
recorded pairs), `from` and `to` (ISO time or epoch ms, `[from, to)`, at most 24 hours) and return exactly the
shapes the web app's history readers already parse:

| endpoint | extra parameters | response (same as the app's current reader) |
| --- | --- | --- |
| `GET /api/history/heatmap` | `every` (s, ≥ 5, default 5), `offset`, `limit` (default 1000, max 5000) | `RecordedSnapshot[]`, one per `every` seconds (earliest wins) — like `ob_history` |
| `GET /api/history/footprint` | `bin` (price), or `tick` + `minutes` (bin = tick × the app's per-timeframe ticks) | `{ first, cutoff, minutes: [minuteMs, [[bin, buy, sell], …]][] }` — like `ob_footprint` |
| `GET /api/history/cvd` | — | `{ first, cutoff, minutes: [minuteMs, buyCoin, sellCoin, buyQuote, sellQuote][] }` — like `ob_cvd` |
| `GET /api/history/profile` | `bin` (price) | `{ first, cutoff, levels: [price, buy, sell][] }` — like `ob_trade_profile` |

- **Data:** closed hours come from R2; the hour in progress (and any hour still waiting to upload) comes from the
  recorder's memory. They are merged by timestamp, so a range across both has no gap and no duplicate.
- **Join point:** every response carries `X-Covered-Until` (the newest moment it covers). For the three trade
  endpoints this equals `cutoff`: a range ending within the last 60 s drops its newest second, so the app adds
  live trades from `cutoff` on. Heatmap pages also send `X-Has-More: true` when `limit` cut them short.
- **Access:** every request needs `Authorization: Bearer <Supabase access token>` of a signed-in user. Tokens are
  verified only with the project's published public keys (ECC P-256 / ES256), fetched over HTTPS from
  `SUPABASE_URL/auth/v1/.well-known/jwks.json`, cached and refreshed every 10 minutes and at once when a token names
  a key the service has not seen (so key rotation needs no redeploy). No JWT secret is used or stored. Missing,
  expired, tampered or unknown-key tokens get 401; if the key set cannot be fetched every token is rejected. Browser requests are accepted only from `ALLOWED_ORIGINS` (403 otherwise).
  Unknown symbols and ranges over the limit get 400. If `SUPABASE_URL` is not set the API answers 503 and
  recording carries on.
- **Caching:** ranges that ended more than 3 minutes ago are sent with `Cache-Control: private, max-age=86400,
  immutable`; anything newer with `private, max-age=5`. (`private`: browsers cache it, shared caches do not, so data
  never reaches someone without a token.) Decoded stored hours are kept in an in-memory LRU (`HISTORY_CACHE_MB`), so
  the same hour is downloaded once. Responses are gzip/brotli compressed.
- **Safety:** at most 2 reads are processed at once (40 more may wait, then 503 + `Retry-After`); reads yield to the
  event loop between hours so the 5-second snapshots and hourly uploads keep their schedule. Slow (> 1.5 s) and failed
  storage reads are logged (`history: slow storage read`, `history: storage read failed`); a failed read returns 502
  and is never cached.

## Website connection

Set `VITE_RECORDER_URL` in the website environment to this service's HTTPS base address (no `/api` suffix).
The website sends the current signed-in Supabase token, discovers active pairs with authenticated
`GET /api/history/pairs` (`{ pairs: string[] }`), and reads oldest/latest coverage with
`GET /api/history/status?symbol=...` (`{ retention, recorder }`). Deploy this recorder revision before
connecting the website; older deployments return 404 for discovery and the website safely stays live-only.
Status ranges include stored and in-memory snapshots, are cached for five minutes, and do not modify recording.
Storage byte budgets are unavailable (zero sentinel), so the website shows the actual range rather than a fake budget.
If discovery or a history read fails, the website makes no automatic history retry until reload or session change.

## Configuration

All settings come from environment variables; nothing secret is in the code or the repo. See `.env.example`.

| variable | required | notes |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | yes | Cloudflare account id |
| `R2_ACCESS_KEY_ID` | yes | R2 API token access key (Object Read & Write on the bucket) |
| `R2_SECRET_ACCESS_KEY` | yes | R2 API token secret |
| `R2_BUCKET` | yes | bucket name |
| `R2_ENDPOINT` | no | default `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_PREFIX` | no | default `depthlens` |
| `PORT` | no | health + read API port, default 8080 (Railway sets it) |
| `SUPABASE_URL` | for the read API | e.g. `https://<project-ref>.supabase.co`; its public signing keys verify access tokens |
| `ALLOWED_ORIGINS` | no | comma-separated web origins (`*` = one label); defaults to the app's published + preview domains and localhost |
| `HISTORY_MAX_RANGE_HOURS` | no | longest range per request, default 24 |
| `HISTORY_CACHE_MB` | no | in-memory cache of decoded stored hours, default 160 |

`.env` and `.env.*` are git-ignored (only `.env.example` is tracked) and excluded from the Docker image.

## Run locally

Requires Node 20+.

```bash
cd recorder
npm ci
cp .env.example .env        # fill in the values; never commit this file
set -a; . ./.env; set +a    # load them into the shell
npm run dev                 # or: npm run build && npm start
curl localhost:8080/health
npm test                    # offline tests: grid, trades, hourly files, retention, pairs, read API, tokens
```

## Deploy to Railway

1. New Project → Deploy from GitHub repo → pick this repository.
2. Service → Settings → **Root Directory: `recorder`**. Railway then uses `recorder/railway.json` and the
   `Dockerfile` in this folder only; the web app is not built.
3. Settings → **Region: Southeast Asia (Singapore)**. Binance's futures servers are in Tokyo, so Singapore gives the
   lowest latency and the fewest dropped connections. **Do not pick a US region**: Binance blocks US IP addresses
   and every connection would fail. EU West (Amsterdam) works as a fallback.
4. Variables → add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (and optionally
   `R2_PREFIX`), plus `SUPABASE_URL` for the read API. Do not set `PORT`; Railway provides it.
5. Keep **one replica**. Two replicas would record the same pairs twice and race on the same hour files.
6. Deploy. The health check uses `/health`; logs are one JSON line per event (search e.g. `"recorded set"`,
   `"hour uploaded"`, `"retention deleted day"`).

For the R2 bucket, choose the **Asia-Pacific** location hint so uploads from Singapore stay short.

7. Public address for the read API: Service → Settings → Networking → **Generate Domain**. Railway gives an
   `https://<name>.up.railway.app` address that forwards to `PORT`; the app calls
   `https://<name>.up.railway.app/api/history/...`. A custom domain can be added on the same screen.

Memory: a busy hour for 20 pairs is held in memory until it is written, plus the read cache (`HISTORY_CACHE_MB`) and
up to two reads in progress; allow 1 GB.
