import { trimPrefix } from './archive.js';

// Keep ten UTC days per pair, today included: on day eleven, day one is deleted.
export const RETENTION_DAYS = 10;
const DAY_MS = 86_400_000;

export function oldestKeptDay(now: number, keepDays = RETENTION_DAYS): string {
  const today = Math.floor(now / DAY_MS);
  return new Date((today - (keepDays - 1)) * DAY_MS).toISOString().slice(0, 10);
}

export type ParsedKey = { symbol: string; day: string; hour: string };
export function parseObjectKey(prefix: string, key: string): ParsedKey | null {
  const p = trimPrefix(prefix);
  if (!key.startsWith(`${p}/`)) return null;
  const m = /^([A-Z0-9]+)\/(\d{4}-\d{2}-\d{2})\/(\d{2})(?:\.[^/]+)?\.json\.gz$/.exec(key.slice(p.length + 1));
  return m ? { symbol: m[1] as string, day: m[2] as string, hour: m[3] as string } : null;
}

export type RetentionPlan = { cutoff: string; deleteKeys: string[]; days: { symbol: string; day: string; objects: number }[] };
/** Which stored objects to delete: every recognised hour file whose UTC day is older than the kept window. */
export function planRetention(prefix: string, keys: Iterable<string>, now: number, keepDays = RETENTION_DAYS): RetentionPlan {
  const cutoff = oldestKeptDay(now, keepDays);
  const deleteKeys: string[] = [];
  const days = new Map<string, { symbol: string; day: string; objects: number }>();
  for (const key of keys) {
    const parsed = parseObjectKey(prefix, key);
    if (!parsed || parsed.day >= cutoff) continue;
    deleteKeys.push(key);
    const k = `${parsed.symbol}|${parsed.day}`;
    const entry = days.get(k) ?? { symbol: parsed.symbol, day: parsed.day, objects: 0 };
    entry.objects++; days.set(k, entry);
  }
  return { cutoff, deleteKeys, days: [...days.values()].sort((a, b) => a.symbol.localeCompare(b.symbol) || a.day.localeCompare(b.day)) };
}
