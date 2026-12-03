import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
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
  { kind: "dom", tool: "DOM", name: "DOM", title: "Read the ladder", text: "A live depth-of-market ladder with sizes at every price.", bullets: ["Bid and ask depth bars", "Large walls highlighted", "Auto price grouping", "Spread and last trade in the middle"] },
  { kind: "footprint", tool: "Footprint", name: "Footprint", title: "Look inside every candle", text: "Buy and sell volume at each price level, built from real trades.", bullets: ["Bid × Ask, Delta or Volume modes", "Imbalances shown in bold", "Point of control outlined", "24 hours saved in your browser, with backfill"] },
  { kind: "cvd", tool: "CVD", name: "CVD", title: "Who is really pushing price", text: "Cumulative volume delta under your chart, synced with every candle.", bullets: ["Exact taker buy/sell delta", "Line, candles or delta histogram", "Daily, weekly or visible-range reset", "Shared crosshair and time axis"] },
  { kind: "profile", tool: "Volume Profile", name: "Volume Profile", title: "Where volume actually traded", text: "A price histogram for the visible range with key levels marked.", bullets: ["Point of control line", "Value area high and low", "Tick-aligned rows", "Updates with live trades"] },
  { kind: "whales", tool: "Whale Trades", name: "Whale Trades", title: "Spot the big players", text: "Large trades circled on the chart, sized by their USDT value.", bullets: ["Auto or custom USDT threshold", "Bursts merged into one circle", "Live whale feed", "24 hours of saved history"] },
  { kind: "liquidations", tool: "Liquidations", name: "Liquidations", title: "Watch forced exits", text: "Long and short liquidations per candle, with bubbles on price.", bullets: ["Binance and Bybit liquidation feeds", "Long vs short histogram", "Merged bubbles at the price", "24 hours kept in your browser"] },
  { kind: "pressure", tool: "Price Pressure", name: "Price Pressure", title: "Control & Attack at a glance", text: "Plain-language strips tell you who is in control and who is attacking.", bullets: ["Buyers / sellers in control", "Buyers / sellers attacking", "Pressure panes per candle", "Opens in its own window"] },
  { kind: "radar", tool: "Flow Radar", name: "Flow Radar", title: "Setups found for you", text: "Flow Radar scans taker flow and marks setups right on the candles.", bullets: ["Setup A / B markers", "Short-timeframe patterns", "Higher-timeframe marks", "Outcome scoreboard"] },
];

const TOOL_TAGS: Record<string, string> = { heatmap: "Resting liquidity", footprint: "Bid × ask per level", dom: "Depth ladder", cvd: "Cumulative delta", profile: "POC · VAH · VAL", whales: "Large prints", liquidations: "Forced exits", pressure: "Control & attack", radar: "Setup scanner" };

const SUITES: { id: string; code: string; name: string; text: string; kinds: string[] }[] = [
  { id: "liquidity", code: "A", name: "Resting liquidity", text: "Where orders wait in the book, and how they move as price approaches.", kinds: ["heatmap", "dom"] },
  { id: "aggression", code: "B", name: "Intra-bar aggression", text: "Who traded at each price inside the candle, and where volume settled.", kinds: ["footprint", "cvd", "profile"] },
  { id: "flow", code: "C", name: "Large & forced flow", text: "Big prints and liquidations marked where they happened.", kinds: ["whales", "liquidations"] },
  { id: "tactics", code: "D", name: "Pressure & setups", text: "Plain-language reads of control, attack and recurring setups.", kinds: ["pressure", "radar"] },
];

const HERO_POINTS: [string, string][] = [["Feeds", "Binance · Bybit"], ["Data", "Live trades & order book"], ["Setup", "Runs in your browser"]];

const STATS: [string, string][] = [["9", "Order flow tools"], ["2", "Exchange feeds: Binance + Bybit"], ["Rolling", "Recorded BTCUSDT depth history"], ["0", "Installs — runs in your browser"]];

function Landing() {
  const [choose, setChoose] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  const navigate = useNavigate();
  const [account, setAccount] = useState<Profile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [theme, setThemeState] = useState("gold");
  useEffect(() => {
    setThemeState(readSavedTheme(STORAGE_KEY));
    let on = true;
    const sync = (uid: string | undefined) => { if (!uid) { setAccount(null); setAuthReady(true); return; } void loadProfile(uid).then(p => { if (on) { setAccount(p); setAuthReady(true); } }); };
    void supabase.auth.getSession().then(({ data }) => sync(data.session?.user.id));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => sync(s?.user.id));
    return () => { on = false; sub.subscription.unsubscribe(); };
  }, []);
  // Same saved theme the terminal uses, so the whole site switches together.
  const setTheme = (t: string) => {
    setThemeState(t); applyTheme(t);
    try { const o = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {}; localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...o, theme: t })); } catch { /* storage blocked */ }
  };
  // Only registered, signed-in users can open the terminal.
  const open = (t: string | null) => { if (!account) { void navigate({ to: "/register" }); return; } setTool(t); setChoose(true); };
  const userName = account ? (account.display_name || account.email.split("@")[0] || "Trader") : "";
  const headerRef = useRef<HTMLElement>(null);
  return (
    <div className="dl-site lp-site flex min-h-dvh flex-col">
      <header ref={headerRef} className="lp-header sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--s-border)] bg-[color-mix(in_oklab,var(--s-bg)_75%,transparent)] px-4 py-3 backdrop-blur sm:px-6">
        <span className="s-logo rounded-lg"><img src={logo.url} alt="DepthLens logo" className="size-9 rounded-lg" /></span>
        <span className="text-lg font-bold tracking-wide">Depth<span className="s-gold">Lens</span></span>
        <nav aria-label="Sections" className="lp-topnav ml-8 hidden items-center gap-6 md:flex">
          <a href="#tools">Tools</a><a href="#specs">Specs</a><a href="#pricing">Pricing</a><a href="#terminals">Terminals</a><a href="mailto:depthlens.coy@gmail.com">Support</a>
        </nav>
        <nav className="ml-auto flex items-center gap-2">
          {account ? <button type="button" onClick={() => setShowProfile(true)} aria-label="Open profile" className="flex min-w-0 items-center gap-2 rounded-full border border-[var(--s-border)] py-1 pl-1 pr-3">
            <UserAvatar path={account.avatar_url} name={userName} className="size-8 bg-[var(--s-surface)] text-sm text-[var(--s-gold)]" />
            <span className="lp-user-name max-w-40 truncate text-sm font-medium">{userName}</span>
          </button> : authReady && <>
          <Link to="/login" className="s-btn s-btn-secondary px-3 py-2 sm:px-4">Login</Link>
          <Link to="/register" className="s-btn s-btn-primary px-3 py-2 sm:px-4">Register</Link></>}
        </nav>
      </header>
      <main className="relative z-10 flex flex-1 flex-col">
        <section className="lp-hero relative overflow-hidden px-5 pb-12 pt-12 sm:px-6 md:pb-20 md:pt-20 lg:pt-24">
          <div aria-hidden className="lp-grid pointer-events-none absolute inset-0" />
          <div aria-hidden className="lp-hero-edge pointer-events-none absolute inset-0" />
          <div className="lp-hero-layout relative mx-auto w-full max-w-6xl">
            <div className="lp-hero-copy lp-area-copy">
              <p className="lp-rise lp-telemetry"><span className="lp-live" aria-hidden /><span>BTCUSDT</span><i>Perpetual</i><i>Binance USDT-M</i><i className="hidden sm:inline">Bybit</i></p>
              <h1 className="lp-rise mt-6 text-[36px] font-semibold leading-[1.04] sm:text-[56px] lg:text-[60px]">See the order flow <span className="lp-hero-accent">behind every candle</span></h1>
              <p className="lp-rise lp-hero-sub mt-5 max-w-[34rem] text-[15px] leading-relaxed sm:text-[17px]" style={{ animationDelay: ".1s" }}>A live order flow terminal for Binance USDT futures. Real-time charts, multi-pair tabs, and any timeframe you want — right in your browser, no install.</p>
            </div>
            <div className="lp-rise lp-area-view relative" style={{ animationDelay: ".05s" }}>
              <Hero3DVisual className="h-[300px] w-full sm:h-[420px] lg:h-[500px]" />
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
          <nav aria-label="Tools" className="lp-rise lp-suites relative mx-auto mt-10 max-w-6xl md:mt-14" style={{ animationDelay: ".2s" }}>
            {SUITES.map(g => (
              <div key={g.id} className="lp-suite-col">
                <p className="lp-suite-head"><span>{g.code}</span>{g.name}</p>
                {g.kinds.map(k => { const t = TOOL_SECTIONS.find(x => x.kind === k)!; const i = TOOL_SECTIONS.indexOf(t); const Icon = TOOL_ICONS[t.kind]; return (
                  <a key={k} href={`#tool-${k}`} className="lp-srow" title={t.title}>
                    <span className="lp-srow-ico">{Icon && <Icon className="size-4" />}</span>
                    <span className="min-w-0 flex-1"><span className="lp-tcard-name block truncate">{t.name}</span><span className="lp-tcard-sub block truncate">{TOOL_TAGS[t.kind]}</span></span>
                    <span className="lp-tcard-num-i">{String(i + 1).padStart(2, "0")}</span>
                  </a>); })}
              </div>))}
          </nav>
          <dl id="specs" className="lp-rise lp-specs relative mx-auto mt-6 grid max-w-6xl scroll-mt-20 grid-cols-2 sm:grid-cols-4" style={{ animationDelay: ".25s" }}>
            {STATS.map(([v, l]) => <div key={l} className="flex min-w-0 flex-col-reverse px-4 py-4"><dt>{l}</dt><dd>{v}</dd></div>)}
          </dl>
        </section>
        <PriceTicker />
        <div id="tools" className="scroll-mt-4 border-t border-[var(--s-border)] md:py-6">
          {(() => { let n = 0; return SUITES.map(g => (
            <div key={g.id} id={`suite-${g.id}`} className="lp-suite">
              <header className="lp-suite-title mx-auto w-full max-w-6xl px-5 pt-12 sm:px-6 md:pt-16">
                <p className="lp-suite-code">Suite {g.code}</p>
                <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14"><h2 className="text-xl font-semibold sm:text-2xl">{g.name}</h2><p className="s-muted text-sm md:pt-1">{g.text}</p></div>
              </header>
              {g.kinds.map(k => { const t = TOOL_SECTIONS.find(x => x.kind === k)!; const i = TOOL_SECTIONS.indexOf(t); const flip = n++ % 2 === 1; return <ToolSection key={t.tool} info={t} index={i} flip={flip} onOpen={open} />; })}
            </div>)); })()}
        </div>
        <PricingSection />
        <section id="terminals" className="scroll-mt-16 border-t border-[var(--s-border)] px-5 py-14 sm:px-6 md:py-20">
          <div className="mx-auto max-w-6xl">
            <p className="lp-suite-code">Terminals</p>
            <h2 className="mt-2 text-2xl font-semibold sm:text-3xl">Every tool, one terminal</h2>
            <p className="s-muted mt-3 max-w-lg">Open DepthLens and switch any tool on from the Order flow menu.</p>
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              {([["Crypto Futures", "Binance USDT-M · Bybit", "Live order book, trades and every order flow tool."], ["Forex", "Spot pairs · XAUUSDT", "Candle charts with delayed spot data and drawing tools."]] as const).map(([t, m, d]) => (
                <button key={t} type="button" onClick={() => open(null)} className="lp-launch text-left">
                  <span className="lp-suite-code">{m}</span>
                  <span className="mt-2 block text-lg font-semibold">{t}</span>
                  <span className="s-muted mt-1 block text-sm">{d}</span>
                  <span className="lp-launch-go mt-5 inline-block">Open Terminal →</span>
                </button>))}
            </div>
          </div>
        </section>
      </main>
      {showProfile && account && <ProfileModal account={account} theme={theme} setTheme={setTheme} forex={null} onClose={() => setShowProfile(false)} />}
      <TerminalChooser open={choose} tool={tool} onClose={() => setChoose(false)} />
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
