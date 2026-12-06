# recorder/

- This folder is a standalone Railway service (own package.json, lockfile, tsconfig, tests, Dockerfile) that archives 5s Binance snapshots to R2; never import it from `src/` or add it to the root build/tests, so the web app and recorder deploy independently.
- Snapshot fields mirror the web app's `RecordedSnapshot` (src/lib/heatmap-recorded.ts) and the SQL grid rules; change them only together, because the app parses this exact shape.
- Pure rules (grid, trades, archive, retention, pairs, order-book) stay network-free so `npm test` runs offline.
- Uploads merge with an existing hour file and never overwrite an unreadable one, because recorded gaps cannot be recovered.
- The recorded pairs are a fixed list (RECORD_PAIRS env overrides) resolved once at start-up, never ranked by volume or re-selected while running, so the archive covers a stable, user-chosen set.
- The read API lives in the same server as /health (no second service); history.ts mirrors the web app's SQL readers (ob_history/ob_footprint/ob_cvd/ob_trade_profile) exactly, so switching the app needs no parsing change.
- Reads only peek at recorder memory (HourBuffers/UploadQueue copies), read memory before storage, run through a small concurrency limit and yield between hours, so serving history can never delay, alter or crash recording.
- Read-API tokens are verified only against the Supabase project's published JWKS (asymmetric keys, refreshed on an unknown key id, dropped when a fetch fails); no JWT secret or HS256 path exists, so nothing secret is needed and a key-set outage fails closed.

- Authenticated /pairs reports the active recorder symbols and /status reads per-symbol stored/in-memory range without modifying archives; these let the website discover coverage without duplicating the configured pair list.
