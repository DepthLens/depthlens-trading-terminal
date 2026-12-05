# recorder/

- This folder is a standalone Railway service (own package.json, lockfile, tsconfig, tests, Dockerfile) that archives 5s Binance snapshots to R2; never import it from `src/` or add it to the root build/tests, so the web app and recorder deploy independently.
- Snapshot fields mirror the web app's `RecordedSnapshot` (src/lib/heatmap-recorded.ts) and the SQL grid rules; change them only together, because the app parses this exact shape.
- Pure rules (grid, trades, archive, retention, pairs, order-book) stay network-free so `npm test` runs offline.
- Uploads merge with an existing hour file and never overwrite an unreadable one, because recorded gaps cannot be recovered.
- The recorded pairs are a fixed list (RECORD_PAIRS env overrides) resolved once at start-up, never ranked by volume or re-selected while running, so the archive covers a stable, user-chosen set.
