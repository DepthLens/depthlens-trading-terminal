import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { PriceTicker } from "@/components/site/PriceTicker";
import { ToolSection, type ToolInfo } from "@/components/site/ToolSection";
import { TerminalChooser } from "@/components/site/TerminalChooser";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { Hero3DVisual } from "@/components/site/Hero3DVisual";
import { TOOL_ICONS } from "@/components/site/ToolIcons";
import { SiteFooter } from "@/components/site/SiteFooter";
import { PricingSection } from "@/components/site/PricingSection";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DepthLens — See the order flow behind every candle" },
      { name: "description", content: "DepthLens is a crypto order flow terminal for Binance USDT futures: live charts, multi-pair tabs, and custom timeframes." },
      { property: "og:title", content: "DepthLens — See the order flow behind every candle" },
      { property: "og:description", content: "Live Binance futures charts and order flow tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const TOOL_SECTIONS: ToolInfo[] = [
  { kind: "heatmap", tool: "Heatmap", name: "Heatmap", title: "See where liquidity is resting", text: "Order book depth painted over time, so walls and pulled orders stand out.", bullets: ["Live order book from Binance or Bybit", "Days of recorded BTCUSDT depth (Binance), kept on a rolling basis", "60-minute saved buffer for every other pair", "Price line and trade bubbles over the depth"] },
  { kind: "footprint", tool: "Footprint", name: "Footprint", title: "Look inside every candle", text: "Buy and sell volume at each price level, built from real trades.", bullets: ["Bid × Ask, Delta or Volume modes", "Imbalances shown in bold", "Point of control outlined", "24 hours saved in your browser, with backfill"] },
  { kind: "dom", tool: "DOM", name: "DOM", title: "Read the ladder", text: "A live depth-of-market ladder with sizes at every price.", bullets: ["Bid and ask depth bars", "Large walls highlighted", "Auto price grouping", "Spread and last trade in the middle"] },
  { kind: "cvd", tool: "CVD", name: "CVD", title: "Who is really pushing price", text: "Cumulative volume delta under your chart, synced with every candle.", bullets: ["Exact taker buy/sell delta", "Line, candles or delta histogram", "Daily, weekly or visible-range reset", "Shared crosshair and time axis"] },
  { kind: "profile", tool: "Volume Profile", name: "Volume Profile", title: "Where volume actually traded", text: "A price histogram for the visible range with key levels marked.", bullets: ["Point of control line", "Value area high and low", "Tick-aligned rows", "Updates with live trades"] },
  { kind: "whales", tool: "Whale Trades", name: "Whale Trades", title: "Spot the big players", text: "Large trades circled on the chart, sized by their USDT value.", bullets: ["Auto or custom USDT threshold", "Bursts merged into one circle", "Live whale feed", "24 hours of saved history"] },
  { kind: "liquidations", tool: "Liquidations", name: "Liquidations", title: "Watch forced exits", text: "Long and short liquidations per candle, with bubbles on price.", bullets: ["Binance and Bybit liquidation feeds", "Long vs short histogram", "Merged bubbles at the price", "24 hours kept in your browser"] },
  { kind: "pressure", tool: "Price Pressure", name: "Price Pressure", title: "Control & Attack at a glance", text: "Plain-language strips tell you who is in control and who is attacking.", bullets: ["Buyers / sellers in control", "Buyers / sellers attacking", "Pressure panes per candle", "Opens in its own window"] },
  { kind: "radar", tool: "Flow Radar", name: "Flow Radar", title: "Setups found for you", text: "Flow Radar scans taker flow and marks setups right on the candles.", bullets: ["Setup A / B markers", "Short-timeframe patterns", "Higher-timeframe marks", "Outcome scoreboard"] },
];

const TOOL_TAGS: Record<string, string> = { heatmap: "Resting liquidity", footprint: "Bid × ask per level", dom: "Depth ladder", cvd: "Cumulative delta", profile: "POC · VAH · VAL", whales: "Large prints", liquidations: "Forced exits", pressure: "Control & attack", radar: "Setup scanner" };

const HERO_POINTS: [string, string][] = [["Feeds", "Binance · Bybit"], ["Data", "Live trades & order book"], ["Setup", "Runs in your browser"]];

const STATS: [string, string][] = [["9", "Order flow tools"], ["2", "Exchange feeds: Binance + Bybit"], ["Rolling", "Recorded BTCUSDT depth history"], ["0", "Installs — runs in your browser"]];

function Landing() {
  const [choose, setChoose] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  const open = (t: string | null) => { setTool(t); setChoose(true); };
  const headerRef = useRef<HTMLElement>(null);
  return (
    <div className="dl-site lp-site flex min-h-dvh flex-col">
      <header ref={headerRef} className="lp-header sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--s-border)] bg-[color-mix(in_oklab,var(--s-bg)_75%,transparent)] px-4 py-3 backdrop-blur sm:px-6">
        <span className="s-logo rounded-lg"><img src={logo.url} alt="DepthLens logo" className="size-9 rounded-lg" /></span>
        <span className="text-lg font-bold tracking-wide">Depth<span className="s-gold">Lens</span></span>
        <nav className="ml-auto flex items-center gap-2">
          <Link to="/login" className="s-btn s-btn-secondary px-3 py-2 sm:px-4">Login</Link>
          <Link to="/register" className="s-btn s-btn-primary px-3 py-2 sm:px-4">Register</Link>
        </nav>
      </header>
      <main className="relative z-10 flex flex-1 flex-col">
        <section className="lp-hero relative overflow-hidden px-5 pb-12 pt-12 sm:px-6 md:pb-20 md:pt-20 lg:pt-24">
          <div aria-hidden className="lp-grid pointer-events-none absolute inset-0" />
          <div aria-hidden className="lp-hero-edge pointer-events-none absolute inset-0" />
          <div className="lp-hero-layout relative mx-auto w-full max-w-6xl">
            <div className="lp-hero-copy lp-area-copy">
              <p className="lp-rise lp-badge"><span className="lp-live" aria-hidden />Crypto futures &amp; forex · order flow terminal</p>
              <h1 className="lp-rise mt-6 text-[36px] font-semibold leading-[1.04] sm:text-[56px] lg:text-[60px]">See the order flow <span className="lp-hero-accent">behind every candle</span></h1>
              <p className="lp-rise lp-hero-sub mt-5 max-w-[34rem] text-[15px] leading-relaxed sm:text-[17px]" style={{ animationDelay: ".1s" }}>A live order flow terminal for Binance USDT futures. Real-time charts, multi-pair tabs, and any timeframe you want — right in your browser, no install.</p>
            </div>
            <div className="lp-rise lp-area-view relative" style={{ animationDelay: ".05s" }}>
              <Hero3DVisual className="h-[340px] w-full sm:h-[420px] lg:h-[500px]" />
            </div>
            <div className="lp-rise lp-area-actions" style={{ animationDelay: ".15s" }}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary px-7 py-3 text-base">Open Terminal</button>
                <a href="#tools" className="s-btn lp-btn-quiet px-6 py-3 text-base">Explore the tools</a>
              </div>
              <p className="lp-hero-status mt-4"><span className="lp-live" aria-hidden />Live data from Binance USDT-M futures</p>
            </div>
            <dl className="lp-rise lp-area-points lp-hero-points" style={{ animationDelay: ".2s" }}>
              {HERO_POINTS.map(([k, v]) => <div key={k} className="min-w-0"><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
          <nav aria-label="Tools" className="lp-rise lp-tnav relative mx-auto mt-10 max-w-6xl md:mt-14" style={{ animationDelay: ".2s" }}>
            {TOOL_SECTIONS.map((t, i) => { const Icon = TOOL_ICONS[t.kind]; return (
              <a key={t.tool} href={`#tool-${t.kind}`} className="lp-tcard" title={t.title}>
                <span className="lp-tcard-num">{String(i + 1).padStart(2, "0")}</span>
                <span className="lp-tcard-ico">{Icon && <Icon className="size-[22px]" />}</span>
                <span className="min-w-0"><span className="lp-tcard-name block">{t.name}</span><span className="lp-tcard-sub block">{TOOL_TAGS[t.kind]}</span></span>
              </a>); })}
          </nav>
          <dl className="lp-rise relative mx-auto mt-6 grid max-w-6xl grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--s-border)] bg-[var(--s-border)] sm:grid-cols-4" style={{ animationDelay: ".25s" }}>
            {STATS.map(([v, l]) => <div key={l} className="bg-[color-mix(in_oklab,var(--s-surface)_92%,transparent)] flex flex-col-reverse px-4 py-4 text-center"><dt className="s-muted text-xs">{l}</dt><dd className="text-lg font-bold sm:text-xl">{v}</dd></div>)}
          </dl>
        </section>
        <PriceTicker />
        <div id="tools" className="scroll-mt-4 border-t border-[var(--s-border)] md:py-6">
          {TOOL_SECTIONS.map((t, i) => <ToolSection key={t.tool} info={t} index={i} flip={i % 2 === 1} onOpen={open} />)}
        </div>
        <PricingSection />
        <section className="border-t border-[var(--s-border)] px-5 py-14 text-center sm:px-6 md:py-20">
          <h2 className="text-2xl font-bold sm:text-3xl">Every tool, one terminal</h2>
          <p className="s-muted mx-auto mt-3 max-w-lg">Open DepthLens and switch any tool on from the Order flow menu.</p>
          <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary mt-7 px-7 py-3 text-base">Open Terminal</button>
        </section>
      </main>
      <TerminalChooser open={choose} tool={tool} onClose={() => setChoose(false)} />
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
