import { createServer, type Server } from 'node:http';

// GET /health: per pair, when the last snapshot was written and whether its connections are alive.
export function startHealthServer(port: number, report: () => { ok: boolean; body: unknown }): Server {
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (req.method !== 'GET' || (path !== '/health' && path !== '/')) { res.writeHead(404).end(); return; }
    const { ok, body } = report();
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body, null, 2));
  });
  server.listen(port);
  return server;
}
