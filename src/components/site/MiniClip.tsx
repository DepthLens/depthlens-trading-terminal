import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Play } from 'lucide-react';
import type { ClipKind, Pal } from '@/lib/landing-clips';

// The preview renderers pull in the terminal's drawing code, so they load only once a preview is near the viewport.
type ClipModule = typeof import('@/lib/landing-clips');
let clips: Promise<ClipModule> | null = null;
const loadClips = () => (clips ??= import('@/lib/landing-clips'));

const vis = new Map<string, number>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(f => f());

function palette(el: HTMLElement): Pal {
  const probe = document.createElement('span'); el.appendChild(probe);
  const get = (v: string, fb: string) => { probe.style.color = fb; probe.style.color = `var(${v}, ${fb})`; return getComputedStyle(probe).color || fb; };
  const p: Pal = { up: get('--flow-up', '#22c55e'), down: get('--flow-down', '#ef4444'), poc: get('--flow-poc', '#facc15'), va: get('--flow-value-area', '#ff3d8b'), unsplit: get('--flow-unsplit', '#2dd4bf'),
    text: get('--t-text', '#e6edf3'), muted: get('--t-muted', '#8b98a9'), grid: get('--t-grid', 'rgba(255,255,255,.06)'), bg: get('--t-bg', '#0b0f14'), border: get('--t-border', '#2a2a2a'), accent: get('--t-accent', '#f5b83d'),
    heat: get('--heat-bg', '#050b18'), heatText: get('--heat-text', '#b8c2d6'), heatGrid: get('--heat-grid', '#1e2a40'), fpText: get('--fp-text', '#ffffff'), fpOutline: get('--fp-outline', '#eef0f5'), shadow: get('--flow-shadow', '#050b18'), gold: get('--s-gold', '#f5b83d') };
  probe.remove(); return p;
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lowPower = () => reducedMotion() || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency || 8) <= 2;

/** Terminal-style tool preview. Builds up once when it first comes into view, then keeps playing only while it is the
 *  most visible preview; reduced motion / low-power devices get the finished still frame with a Play button. */
export function MiniClip({ kind, label }: { kind: ClipKind; label: string }) {
  const id = useId(), frameRef = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false), [still, setStill] = useState(false);
  useEffect(() => { setStill(lowPower()); const el = box.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '400px 0px' }); io.observe(el); return () => io.disconnect(); }, []);
  useEffect(() => {
    if (!near) return; const el = box.current, c = cv.current; if (!el || !c) return;
    const ctx = c.getContext('2d'); if (!ctx) return;
    let dead = false, stop = () => {};
    void loadClips().then(m => {
      if (dead) return;
      let pal = palette(el), w = 0, h = 0, raf = 0, last = 0, t = 0, running = false, intro = still ? Infinity : 0, started = still;
      const paint = () => { m.drawClip(kind, ctx, w, h, t, pal, intro); if (intro >= m.INTRO && el.dataset['built'] !== '1') el.dataset['built'] = '1'; };
      const size = () => { const r = el.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); w = r.width; h = r.height; c.width = Math.round(w * d); c.height = Math.round(h * d); ctx.setTransform(d, 0, 0, d, 0, 0); paint(); };
      const frame = (now: number) => { raf = requestAnimationFrame(frame); if (now - last < 33) return; const dt = Math.min(.1, (now - (last || now)) / 1000); t += dt; intro += dt; last = now; paint(); if (!wanted()) halt(); };
      const halt = () => { if (running) { running = false; cancelAnimationFrame(raf); } };
      // The one-time build-up may finish even if another preview became the most visible one meanwhile.
      const wanted = () => !still && (pickActive() === id || (started && intro < m.INTRO));
      const pickActive = () => m.pickActive(vis);
      const sync = () => { const ratio = vis.get(id) ?? 0; if (!started && ratio >= .35) { started = true; intro = 0; }
        if (wanted() && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); } else if (!wanted()) halt(); };
      size(); listeners.add(sync);
      const io = new IntersectionObserver(([e]) => { vis.set(id, e?.isIntersecting ? e.intersectionRatio : 0); notify(); }, { threshold: [0, .2, .35, .5, .65, .8, 1] }); io.observe(el);
      const ro = new ResizeObserver(size); ro.observe(el);
      const mo = new MutationObserver(() => { pal = palette(el); paint(); }); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
      stop = () => { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); mo.disconnect(); listeners.delete(sync); vis.delete(id); notify(); };
    });
    return () => { dead = true; stop(); };
  }, [near, still, kind, id]);
  // Subtle tilt toward the pointer (mouse only, never with reduced motion).
  const tilt = (e: PointerEvent<HTMLDivElement>) => { const el = frameRef.current; if (!el || e.pointerType !== 'mouse' || reducedMotion()) return; const r = el.getBoundingClientRect();
    el.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width - .5) * 6).toFixed(2)}deg`); el.style.setProperty('--rx', `${((.5 - (e.clientY - r.top) / r.height) * 5).toFixed(2)}deg`); };
  const untilt = () => { const el = frameRef.current; if (!el) return; el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };
  return (
    <div ref={frameRef} className="lp-frame" onPointerMove={tilt} onPointerLeave={untilt}>
      <div className="lp-frame-bar"><i /><i /><i /><span className="lp-frame-name">{label}</span><span className="lp-frame-sym">BTCUSDT</span><span className="lp-tf">1m</span><span className="lp-frame-demo">Demo data</span></div>
      <div ref={box} className="relative aspect-[16/10] w-full" data-clip={kind}>
        {near && <canvas ref={cv} className="absolute inset-0 size-full" aria-label={`${label} preview with demo data`} role="img" />}
        {still && near && <button type="button" onClick={() => setStill(false)} className="lp-play" aria-label={`Play ${label} demo`}><Play className="size-5" /></button>}
      </div>
    </div>
  );
}
