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
| `PORT` | no | health server port, default 8080 (Railway sets it) |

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
npm test                    # offline tests: grid, trade aggregation, hourly grouping, retention, pair selection
```

## Deploy to Railway

1. New Project → Deploy from GitHub repo → pick this repository.
2. Service → Settings → **Root Directory: `recorder`**. Railway then uses `recorder/railway.json` and the
   `Dockerfile` in this folder only; the web app is not built.
3. Settings → **Region: Southeast Asia (Singapore)**. Binance's futures servers are in Tokyo, so Singapore gives the
   lowest latency and the fewest dropped connections. **Do not pick a US region**: Binance blocks US IP addresses
   and every connection would fail. EU West (Amsterdam) works as a fallback.
4. Variables → add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (and optionally
   `R2_PREFIX`). Do not set `PORT`; Railway provides it.
5. Keep **one replica**. Two replicas would record the same pairs twice and race on the same hour files.
6. Deploy. The health check uses `/health`; logs are one JSON line per event (search e.g. `"recorded set"`,
   `"hour uploaded"`, `"retention deleted day"`).

For the R2 bucket, choose the **Asia-Pacific** location hint so uploads from Singapore stay short.

Memory: a busy hour for 20 pairs is held in memory until it is written; 512 MB is a comfortable allowance.
