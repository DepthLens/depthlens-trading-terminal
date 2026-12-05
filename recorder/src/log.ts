// One JSON line per event so Railway's log search can filter by fields.
type Fields = Record<string, unknown>;
const out = (level: string, msg: string, fields?: Fields) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields }));
export const log = {
  info: (msg: string, f?: Fields) => out('info', msg, f),
  warn: (msg: string, f?: Fields) => out('warn', msg, f),
  error: (msg: string, f?: Fields) => out('error', msg, f),
};
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
