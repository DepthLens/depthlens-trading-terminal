import { useEffect, useRef, useState } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Thin yellow scroll-progress line, darker header after scroll, smooth anchor scrolling. Landing page only. */
export function LandingScrollFx({ headerRef }: { headerRef: React.RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    if (!reduced()) root.classList.add("lp-smooth");
    let raf = 0;
    const paint = () => {
      raf = 0;
      const max = root.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${p})`;
      headerRef.current?.toggleAttribute("data-scrolled", window.scrollY > 24);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(paint); };
    paint();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { root.classList.remove("lp-smooth"); window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [headerRef]);
  return <div aria-hidden className="lp-progress"><div ref={bar} className="lp-progress-bar" /></div>;
}

/** Counts a leading number up once when visible; text after the number is kept. */
export function CountUp({ value }: { value: string }) {
  const m = /^(\d+)(.*)$/.exec(value);
  const target = m ? Number(m[1]) : 0, rest = m ? m[2] ?? "" : "";
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !m || target === 0 || reduced()) return;
    setN(0);
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => { const k = Math.min(1, (t - t0) / 900); setN(Math.round(target * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }, { threshold: .4 });
    io.observe(el);
    return () => { io.disconnect(); if (raf) cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return <span ref={ref} className="tabular-nums">{m && n !== null ? `${n}${rest}` : value}</span>;
}

/** Headline revealed word by word (~600ms total). */
export function WordReveal({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  const words = text.split(" ");
  return <>{words.map((w, i) => <span key={i} className={`lp-word ${className ?? ""}`} style={{ animationDelay: `${delay + i * (0.6 / words.length)}s` }}>{w}{i < words.length - 1 ? "\u00a0" : ""}</span>)}</>;
}
