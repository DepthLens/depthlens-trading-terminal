# PROTECT.md — permanent rules for every change

Read this file before any change. It applies to every future request.

## 1. Features that must never break
- Query-only `?demo=1` fixtures for Heatmap, Volume Profile and Footprint, always watermarked DEMO DATA and never saved into live caches.
- Shared CSS flow palette across four themes; Heatmap fixed #050b18 background, tick-precision axes, fitted depth band and crisp right-anchored 3–12px columns.
- Heatmap base row is tick-clamped niceStep(synced depthSpan/150), saved with calibration per source/symbol in IndexedDB even after history expires. Center fits 1.15 depthSpan; 20-row minimum and ±5% zoom cap. Persistent offscreen ring texture paints new columns; sampled color histogram every five seconds.
- VPVR 1px row gaps, 45% outside-area bars, bright yellow outlined POC, shaded VAH/VAL band and range/row label. Nice tick rows target 60 with 40% hysteresis; direct incremental trade deltas, no repeated live-map scans. Visible history beyond three days is labeled honestly.
- Footprint empty columns keep the cluster width with dashed outlines, a small candle and width-gated no-data text; 1px gaps, minimum 12% volume bars, bold imbalance text with dark shadow. Fit 110px only on enable/timeframe/explicit Fit, never unrelated render or manual zoom; settings show coverage minutes and source.
- Live price in the top bar with status dot; source is always Auto in the background (no visible selector; Binance vs Bybit latency compared, faster one used, re-checked every 60s); an open but silent source shows amber "No trades from <source> yet" instead of red Offline.
- WebSocket connection manager (max 3 open sockets, failover, exponential backoff)
- Pair list with search (pinned BTC/ETH/BNB, sorted by 24h volume), prices follow the active source; lists every USDT perpetual that is trading, crypto and TradFi alike (Gold XAUUSDT, Silver XAGUSDT, stocks, commodities, FX, indices) via `isListedPerpetual` (no single contract-type value; dated futures excluded); TradFi rows show a name such as "Gold · Perp" (XAUTUSDT stays "Tether Gold") and search matches symbol or name
- Chrome-style pair tabs (max 10, per-tab timeframe, persisted)
- Timeframes (1m–1d) and Custom timeframe
- Candle chart scroll-back: reaching the oldest loaded candles fetches the next older Binance page (one request at a time, custom timeframes page in the largest dividing native interval after a 1m alignment fill), shows "Loading older candles…", stops for good with "Start of available history reached", never interrupts the live candle; pair/timeframe change resets.
- Candle chart: live candle, OHLC legend, magnet crosshair, Zoom In, Zoom Out, Reload in one dock centred near the bottom of the chart on desktop and phone
- Drawing toolbar on every pair (PriceChart; hairline square-cornered left rail with group flyouts and accent-edge active state; phone: slim chevron tab docked to the chart's left edge that slides the rail out): Cursors (Cross/Dot/Arrow/Eraser), Lines (Trend Alt+T, Ray, Extended, Horizontal line Alt+H, Horizontal ray Alt+J, Vertical Alt+V, Parallel channel), Fib retracement Alt+F/extension (custom levels), Shapes (Rectangle, Circle, Path, Brush), Annotation (Text, Note, Arrow, Price label), Long/Short position (2:1 default), Measure (Shift+click)/Price range/Date range, Zoom area; Magnet Off/Weak/Strong, Keep drawing mode, Lock, Hide, Undo/Redo (Ctrl+Z/Y), Remove all. Star tools into a draggable favourites bar; selected drawing gets a floating bar (8 colours, 1–4px, solid/dashed/dotted, lock, clone, settings, delete); double-click settings dialog; Ctrl+C/V; right-click menu. One series primitive anchored to time/price, saved per pair in localStorage only, included in checkOverlayStability.
- Live price line with axis tag
- Candle countdown: always on under the live price tag (no menu entry, no setting), restored by user request.
- Funding Rate and Open Interest (Derivatives group): Binance REST only (premiumIndex every 3s, funding history 8 periods, openInterest every 15s, openInterestHist 5m/15m/1h/4h/1d), compact cards over the chart, polling stops on close/pair change; neutral data, no signals.
- Whale Trades: existing-feed USDT detection, per-source/pair 60min Auto 99.9th percentile with 25K floor or fixed/custom; default 2s/5-tick same-side bursts, VWAP/count, 24h IndexedDB every 10s and real rate-limited backfill. Saved settings, native price/time circle primitive, feed navigation/flash, count, tooltip, hidden during Heatmap and query-only watermarked demo; no sockets.
- Tools: the Order flow button drops down its menu under the button with the Pairs animation (ps-in, reverse to close), grouped Chart / Order book / Trades & delta / Pressure & flow / Derivatives / Setups, with search, active dots, on/off switches only (no gears) and Turn all off. An Edit button next to Order flow (same style and animation; phone: icon beside the Tools icon) shows one settings section per tool that is on, each with Reset to default (pane sizes kept); all Heatmap, DOM and Flow Radar options live there, not on screen. Heatmap windows are 5m/15m/30m/60m/4h (older days via scroll-back).
- Pairs selector: no left column; a yellow Pairs button (coins icon) next to Order flow (phone: beside the Tools icon) morphs into a search box with the list floating below; opens with / or Ctrl+K, Enter picks the best match, closes on pick/Esc/×/outside click.
- CVD: saved free Tools switch and settings; native resizable pane below candles (22% desktop, 25% mobile, minimum 90px), hidden with Heatmap, shared time scale/crosshair and equal fixed-minimum right axes. Exact own-timeframe Binance taker deltas, 1500-candle pages loaded as the view scrolls back, at most six per request and no total cap, until the exchange has nothing older (Custom from 1m); notes "Loading older CVD…" / "Start of available history reached", absolute live kline updates; real Bybit trades plus recent 1000 with execution-ID deduplication and honest since label. Daily UTC/Weekly/Visible start (200ms idle)/Continuous, Line/Candles/Delta histogram, USDT/coin, reset marks and zero line; no extra sockets.
- CVD recorded pairs: candles from the recording start use recorded Binance trades (read-only recorder /cvd per-minute buy/sell, fixed 6h pages, 36-page LRU, open page refreshed every 20s, failures never cached) plus live Binance trades from the newest recorded second (shared binance:footprint socket even under Auto/Bybit); note "Source: recorded trades (Binance BTCUSDT) from <start> UTC · Live candle: Binance"; older candles keep Binance candle totals with "not recorded". Unrecorded symbols unchanged.
- Volume Profile candle overlay: active-source cached 1m history, live trade volume, tick-aligned histogram, POC/VAH/VAL, hover details, saved settings and mobile sheet; hidden during Heatmap, no extra sockets.
- Volume Profile recorded pairs: built from recorded Binance trades (read-only recorder /profile, cached hourly pages) plus live Binance trades after the recorded cutoff; "Source: recorded trades (Binance BTCUSDT)", Partial/No recorded trades notes; periods Today/Yesterday/Asia/London/New York/1h/4h/12h/24h/3d/Visible/Custom; optional delta per row and naked POCs; hover shows delta and % of period. Unrecorded pairs keep the candle method with "Source: candles/live".
- Footprint cluster overlay: real trades only (active source, no extra sockets), 1m bid/ask buckets on a fixed tick grid kept 24h in IndexedDB, rate-limited real-trade backfill, saved settings and mobile sheet, hidden during Heatmap, included in checkOverlayStability. Narrow candle on left, bold 11px white centered bid x ask, proportional volume bars, same-row whole-cell imbalance (300%, adjustable 150–500%), light POC outline, totals and Bid x Ask/Delta/Volume modes. Auto fixed-grid tick-multiple rows remain at least 14px at the vertical scale with 40% hysteresis, real size shown in settings; cells clipped to high/low. Enable and Fit footprint set 110px spacing and latest candles; 16–69px draw thin per-level delta bars (green/red, strength by size) inside high–low with a yellow POC tick and thin wick; below 16px a body coloured by candle delta with a yellow POC dot; no inner tint bodies; a delta row under the chart (numbers ≥48px, mini-bars narrower); detailed candles with no data use a small candle inside a dashed column. Default saved USDT volume unit or coin, "Footprint data since HH:MM", and coin-volume debug comparison within 5% for a fully covered candle.
- Footprint recorded pairs: candles from the recording start use recorded Binance trades (read-only recorder /footprint per-minute bins, fixed time pages, 36-page LRU, only visible candles + margin requested, closed candles cached) plus live trades from the newest recorded second; label "Source: recorded trades (Binance BTCUSDT) from <start> UTC" + "Live candle: Binance" — the forming candle uses Binance trades (dedicated binance:footprint aggTrade socket with 90s REST fill and aggTrade-ID dedupe) even when Auto picks Bybit; only if Binance is unavailable "Live candle: Bybit (different exchange, not comparable)"; older candles keep the live method with a faint "not recorded" note; rows grouped in multiples of the timeframe's server bin; stacked imbalances (3+ rows) get a right-edge bar. Unrecorded symbols "Source: live".
- Live price axis tag and candle timer are green when the candle is up and red when down.
- Order book engine and Book debug panel
- DOM ladder: Tools switch (saved), resizable right panel 220–420px (default 280) beside chart or Heatmap, 60% bottom sheet on mobile; canvas ladder ≤10 fps, bids group down/asks up on a fixed tick-multiple grid (Auto ~0.3%/side with 40% hysteresis, x1–x100), 15/25/40 rows per side with empty rows, middle last-trade row with arrow and spread, outlined best rows, header with source/status/best bid/ask/mid/imbalance, sync overlay, walls (2–10× median), flash, cumulative, USDT/coin, hover/tap details, Re-center after scroll; uses the existing engine only, no sockets.
- Heatmap view (cells, trade bubbles, controls, zoom/pan, tooltip). Time navigation: sideways drag/Shift+wheel/swipe moves time (right = past), plot wheel steps the time window, price-axis wheel or pinch zooms price; Live ▶ when paused (no Go to date section; Replay keeps its own date/time picker), dated range text, paged recorded history with Loading history…, blank "No data recorded" slots, "History kept" in settings.
- Pro Heatmap: navy→white percentile colour scale (Contrast, lower/upper cut-off, Auto-fit), right-side price-aligned COB ladder + session SVP with POC, Time & Sales (off by default, hover pauses, size filter), lower Volume/CVD/Imbalance panels with draggable height, Pulled/Iceberg/Absorption markers with hover, glossy bubbles split horizontally (buy green top, sell red bottom), blue→yellow→white depth palette; with merge and size text, Replay (1/5/20/60×, slider, Exit), per-account alerts with 5-minute de-dup; phone Book/Panels/T&S switches live in Edit.
- Heatmap BTCUSDT: the live order book stays on Binance (same exchange as recorded history) even when Auto or the user picks Bybit for the price; the fitted band uses the nearest 1000 levels per side, capped at 500 USDT (other pairs retain the 2% cap), starts with 2-USDT rows and rejects broken browser calibration before restore; valid saved history and SQL recordings remain untouched. Full-window column sizing never collapses to sparse live coverage; Edit Reset restores the 15m/x1 view, current-price center and fitted zoom. Unsynced seconds become marked gaps (filled by recorded history) so the time grid stays continuous.
- Heatmap history: module-level buffer per source+pair that never resets (only a source change clears it), IndexedDB restore after refresh with a dim gap stripe, 60-minute price/trade backfill, "Price and trades only" label
- Mobile layout (below 768px and phone landscape): Pairs button dropdown, compact one-row top bar with settings menu, scrollable tabs and timeframe row, Tools icon with Book debug inside, tap-to-expand OHLC legend, floating chart buttons, single status indicator, heatmap header with Center and Replay, safe areas
- Control & Attack bars: REMOVED from the terminal by user request (no menu entry, no top/bottom strips). The /pressure page keeps its own strip.
- Price chart and Price Pressure pop-out load older candles at the left edge (30 bars), "Loading older candles…" / "Start of available history reached".
- Front page, login and register pages (login and register show the landing's four terminal-style previews: Heatmap, Footprint, Delta & CVD, Volume Profile)
- Chart Zoom/Reload dock sits at the horizontal centre of the chart on desktop and phone.
- Front page Memberships section: the three Profile plans (from plans.ts) as cards with Choose plan → WhatsApp, revealed with the landing rise animation. Terminal chart area replays the same rise animation on first show, pair change and tool on/off (opacity/transform only, reduced-motion fade).
- DepthLens logo and favicon
- Site-wide theme: the Profile theme (nine presets incl. Onyx & Champagne Gold) recolours terminal, landing, login and register together; Black & Gold keeps the neutral hero.
- Landing header shows the signed-in user's picture and name (opens Profile); signed-out visitors see Login/Register and Open Terminal sends them to Register. Profile picture upload (PNG/JPG/WebP ≤2 MB, private avatars bucket).

## 2. Rules
- Before any change, read PROTECT.md.
- Change only what the request asks. Do not rename, remove or restyle anything else.
- Do not touch the WebSocket manager, order book engine or chart setup unless the request is about them.
- If a request conflicts with a rule, stop and tell the user.

## 3. Smoke test after every change
1. The page loads with no console errors.
2. The BTCUSDT price moves.
3. Switch 3 pairs and 3 timeframes.
4. Tools opens.
5. Heatmap turns on and off.
6. Desktop and a 390x844 phone view are not broken.
7. Run checkOverlayStability() after scrolling/zooming; log PASS or FAIL for every overlay with at most 1px error. This includes "Footprint within high/low" (no cell outside its candle) and "Volume Profile bar height" (no bar taller than one row).
8. With Footprint on and zoomed in, small rows with numbers appear and Footprint debug logs PASS for a fully covered candle.
10. Turn DOM on: best bid/ask match Book debug, ladder updates, sockets ≤4, chart/live price/tools unchanged; turn it off.
9. Check demo at 1366x768 and 390x844 in navy/light/midnight/ocean: many thin Heatmap rows/bright band, clear VP outside-area and POC, readable Footprint plus consistent empty columns. Confirm watermark is absent without query.
11. Turn CVD on at desktop/phone, verify Binance BTC 1m/5m/1h and ETH 15m then Bybit, all anchors/modes/units, pane resizing and moving live price; run checkPaneAlignment() after scroll/zoom (candle x and right axes within 1px), with Volume Profile/Footprint/DOM/timer and Heatmap hiding; sockets ≤4 and no console errors.

12. Whale Trades: BTC/ETH/DOGE 1m/5m desktop 1366x768 and phone 390x844, Bybit and Binance when delivering; demo appearance, feed navigation/flash, settings restore, four-direction drag/zoom, circle price stability ≤1px, moving live price, Heatmap hiding and coexistence with all other tools, sockets ≤4, no console errors.

13. Control & Attack bars and Candle countdown do not appear in the terminal menu or chart.

Report the result as a short list.

Whale Trades last verified Nov 1 2026: sockets, 15 tool pairs, IndexedDB restore, 10-minute live run, Auto→Bybit and Binance silent message pass. Still unverified: live Binance trades (none delivered in the test browser).

## 4. Keep this list current
After every change, add any new feature to the list in section 1.

## 5. Chart overlay rules
- Every drawing on the candle chart (lines, zones, bars, labels, countdown) must be a native price line, a series primitive, or a marker.
- Anchor overlays to price and time values, never to pixel positions. Separate canvas layers are forbidden on the candle chart.
- The Heatmap view has its own axes and is exempt.
- Volume Profile levels use native series price lines and bars use a series primitive. Recalculate on pair/timeframe/range/settings changes and 200ms after pan/zoom stops, never while dragging.

## Floating tool windows (Part 1: Heatmap, DOM, Book debug, Whale feed)
- Rules live in browser-safe `window-manager.ts` (saved under `depthlens-windows`); `ToolWindows.tsx` is a layer above the chart that takes pointer events only on windows and minimized chips, and never touches chart internals.
- Tools menu: "Tool windows: Floating | Docked" and "Reset windows"; per-tool Dock/Float; Close turns the tool off (Whale feed: feed setting off; Book debug: off). Minimized windows stay mounted and only pause drawing. Phones (below 768px) never use windows.
- Smoke: at 1366x768 open DOM, Heatmap, Whale feed and Book debug together; drag, resize, minimize, restore, close, refresh (positions return); chart pans/zooms outside windows; live price moves; sockets ≤4; no console errors.

## Pressure page
- The toolbar "Pressure" button (desktop and phone) opens /pressure?symbol&tf&source in a NEW TAB; /popout/pressure and /popout/price-pressure redirect there.
- /pressure always shows, stacked: header, candles (~45%), Control & Attack strip, both Price Pressure panes — no section toggles. Own isolated chart, max 1 socket, same-origin BroadcastChannel "depthlens-sync" follow/lock.
- Theme tokens must be converted to rgb (canvas) with fallbacks before reaching lightweight-charts; it cannot parse oklch.
- Smoke: open /pressure?symbol=BTCUSDT&tf=1&source=bybit at 1000x700 and 390x844: "Loading candles..." then candles, strip text and both pane labels, live updates, 1 socket, no console errors.
- Tools menu "Tool windows": Pop-out window | Floating | Docked; tools without pop-out support use Floating.
- /pressure shows only header, Control & Attack strip and the two Price Pressure panes; the candle series stays hidden (pane stretch 0.02, no price line/last-value label).
- Default theme (legacy navy key): black/white chrome, bg #000000, panel #0D0D0D, border #2A2A2A; white primary/selected controls with black text, outlined ghost controls; color only where it carries meaning.
- Black & White theme (`data-theme="bw"`): chrome only — bg #000, panel #0E0E0E, border #3D3D3D, text white, accent white with black text. Candles, buy/sell, heatmap, footprint, whale and pair colors stay untouched. Switch: top-bar contrast button (returns to the previous theme) and the Profile dialog theme row; both persist. Active theme buttons need `btn-accent text-t-accent-fg-sm` or the Button's default `text-primary-foreground` wins and turns white-on-white.
- Theme smoke: unit suite once, computed colors at 1366x768/390x844, meaningful candles unchanged; /pressure retains hidden candles, strip and two live panes without overlap or console errors.
- Themes are three presets defined only in `src/lib/themes.ts` (White & Royal Blue default, Black & White, Navy & Pink), picked in the profile menu, saved in localStorage, applied to <html> before paint and synced to /pressure; colors carry meaning only for buy/sell, POC, heatmap and status.
- /pressure: candle pane 0 stays hidden (series invisible, no scale, ≤2px tall); only header, strip and two Price Pressure panes are visible.

- Flow Radar (Order Flow menu): own Binance REST klines per radar timeframe (default 1h), Flow Momentum/Trapped Sweep setups, native markers (arrow → ✓/✗/–), stop/target lines for open setups, toast on new setup, scoreboard; rules in flow-radar.ts with tests. No sockets.
- Short-TF Patterns: off-default section inside Flow Radar settings, saved selections, unchanged supplied atlas, price/time-anchored small Setup/Watch circles and describeEvent hover; shares radar candles/delta, no sockets.
- Smoke: compare radar off-default 1h scoreboard/markers, enable patterns on 15m and hover measured monthly line, switch 2h (no patterns, restriction note), retain demo and overlay/pane alignment checks.
- Flow Radar higher-timeframe marks: radar tf defaults to Same as chart; fixed tf differing from chart hides radar marks (note shown); patterns use chart tf; 1h/4h marks via unchanged flow-radar-mtf.ts on last small candle; forming note is panel text only.

- Heatmap recorded history: Binance BTCUSDT fills missing 15m/1h history and extends 4h/24h/7d windows with a "Recorded history" label; live book columns win. Settings show history range/count and load errors are visible. Reads wait for the signed-in session. The approved fresh recorder saves five-second book/trades with a contiguous cursor and per-second prices, capped at seven days/250 MB. Glossy 3D sphere bubbles (buy/sell split portions, thin stems, no text) use shared square-root sizing, saved USDT/coin units and trade tooltips. ?admin=1 shows recorder status.
- Smoke: on Binance BTCUSDT Heatmap pick 4h, confirm the label and no console errors.
- Heatmap screen-sized loading: only visible columns plus a 300-slot margin are built, decoded (lazy, ≤400 rows per frame, LRU-bounded) and painted (changed slots only, batched blits); column width still comes from the full window so the look is unchanged; long live windows use the paged loader; ≤3,000 bubbles; flows refresh ≤4×/s. Smoke: 4h opens within ~2 s, drag back/forward 3× with no long tasks and flat memory.
- Heatmap Wall lines: saved switch (default on), top 0.5/1/2% of visible resting sizes held ≥30s/2m/5m, green bid / red ask lines thickening with size, right-edge "Bid wall 12.4M · 18m" labels, Held / dashed Pulled / grey Broken, fade after 15m/1h/4h, show/hide pulled and broken, info tooltip; same rules on recorded history; detection at most once per second, no sockets.

## Forex
- The Forex terminal was removed on purpose; /forex is not a page. Gold (XAUUSDT), Silver (XAGUSDT) and other TradFi perpetuals stay in the crypto terminal pair list with full tools.

## Accounts (Supabase Auth)
- /terminal and /admin live under the `_authenticated` gate: logged-out or unverified users go to /login?returnTo=…, expired sessions show a short message. Landing, /login, /register, /reset-password and /pressure stay public.
- Private beta: access code checked only in the database (`redeem_beta_code`), saved as `profiles.beta_access`, asked once. Users can update only their display name; roles live in `user_roles`; /admin lists users and toggles beta access via admin-only functions.
- Smoke: logged-out /terminal redirects to login; wrong password shows "Wrong email or password."
- Memberships/Admin: /admin (server-checked is_admin, owner email only), plans Free/Weekly/15 Days/Monthly, paid tools locked with Upgrade for Free/expired, real plan label in Tools, plan line in profile menu/modal, 3-day ending notice.
- First page: word-by-word headline, pulsing Open Terminal with hover sweep, live BTC/ETH/XAU price strip with up/down flashes, staggered tool reveals with side slide and tilt, counting stats, top progress line, sticky darkening header; all off for reduced motion.
- Landing hero: copy (badge, headline, supporting line) → terminal-window product view (title bar with BTCUSDT/1m/live price/DEMO DATA, timeframe + tool strip, drawing rail, status footer) → Open Terminal / Explore the tools → Feeds/Data/Setup spec row; on phones it stacks in exactly that order. Hero motion: lp-rise reveals, one-time console rise and desktop mouse tilt.

## 4. Standalone recorder
- `recorder/` is a separate service (Railway → Cloudflare R2). It is never imported by, built with or bundled into the web app; its credentials live only in Railway environment variables. Run its own tests with `cd recorder && npm test`. Its read API (`/api/history/*`, same server as `/health`) returns the exact shapes of the app's SQL history readers, needs a signed-in Supabase token, verified only with the project's published public keys (JWKS; no JWT secret, rejects all tokens when the keys cannot be fetched), and an allowed origin; the web app reads it through VITE_RECORDER_URL with fresh bearer tokens and discovers recorded pairs through /pairs. Existing paging/cache/refresh policies and live cutoffs are preserved; failures switch to live-only without automatic history retries.
