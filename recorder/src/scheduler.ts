import { errText, log } from './log.js';

export function msUntilUtc(hour: number, minute: number, now = Date.now()): number {
  const d = new Date(now);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, minute);
  if (t <= now) t += 86_400_000;
  return t - now;
}

/** Run fn every day at hh:mm UTC. Returns a cancel function. */
export function dailyAtUtc(hour: number, minute: number, name: string, fn: () => Promise<void>): () => void {
  let timer: NodeJS.Timeout | null = null;
  const arm = () => {
    timer = setTimeout(async () => {
      try { await fn(); } catch (e) { log.error(`${name} failed`, { error: errText(e) }); }
      arm();
    }, msUntilUtc(hour, minute));
  };
  arm();
  return () => { if (timer) clearTimeout(timer); };
}
