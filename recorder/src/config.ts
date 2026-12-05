// Every credential and endpoint comes from the environment; nothing secret lives in code or the repo.
export type Config = {
  r2: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string; endpoint: string };
  prefix: string;
  /** Optional comma-separated override of the recorded pairs (RECORD_PAIRS); empty means the fixed defaults. */
  recordPairs: string;
  port: number;
  binanceRest: string;
  depthWs: string;
  tradeWs: string;
};

const REQUIRED = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const v = (k: string): string => (env[k] ?? '').trim();
  const missing = REQUIRED.filter(k => !v(k));
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')} (see .env.example)`);
  const accountId = v('R2_ACCOUNT_ID');
  const port = Number(v('PORT') || 8080);
  return {
    r2: {
      accountId,
      accessKeyId: v('R2_ACCESS_KEY_ID'),
      secretAccessKey: v('R2_SECRET_ACCESS_KEY'),
      bucket: v('R2_BUCKET'),
      endpoint: v('R2_ENDPOINT') || `https://${accountId}.r2.cloudflarestorage.com`,
    },
    prefix: v('R2_PREFIX') || 'depthlens',
    recordPairs: v('RECORD_PAIRS'),
    port: Number.isFinite(port) && port > 0 ? port : 8080,
    // Public Binance USD-M endpoints (no keys). Depth lives on /public, trades on /market.
    binanceRest: v('BINANCE_REST') || 'https://fapi.binance.com',
    depthWs: v('BINANCE_DEPTH_WS') || 'wss://fstream.binance.com/public/stream',
    tradeWs: v('BINANCE_TRADE_WS') || 'wss://fstream.binance.com/market/stream',
  };
}
