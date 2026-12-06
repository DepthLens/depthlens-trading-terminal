import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export type ExtraHandler = (req: IncomingMessage, res: ServerResponse) => boolean;

// GET /health: per pair, when the last snapshot was written and whether its connections are alive.
// Other paths go to the optional extra handler (the history read API); anything it does not claim is 404.
export function createAppServer(report: () => { ok: boolean; body: unknown }, extra?: ExtraHandler): Server {
  return createServer((req, res) => {
    try {
      const path = (req.url ?? '/').split('?')[0];
      if (path === '/health' || path === '/') {
        if (req.method !== 'GET') { res.writeHead(404).end(); return; }
        const { ok, body } = report();
        res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(body, null, 2));
        return;
      }
      if (extra && extra(req, res)) return;
      res.writeHead(404).end();
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}

export function startHealthServer(port: number, report: () => { ok: boolean; body: unknown }, extra?: ExtraHandler): Server {
  const server = createAppServer(report, extra);
  server.listen(port);
  return server;
}
