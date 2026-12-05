import WebSocket from 'ws';
import { errText, log } from './log.js';

// A WebSocket that always comes back: exponential backoff with jitter (1s .. 30s), and a ping/pong watchdog
// that kills half-open connections so a silent drop is noticed within ~30 seconds.
export type SocketHandlers = { onOpen?: () => void; onMessage: (data: unknown) => void; onClose?: () => void };

export class ReconnectingSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private awaitingPong = false;
  openSince: number | null = null;
  lastMessageAt: number | null = null;
  reconnects = 0;

  constructor(private readonly url: string, private readonly label: string, private readonly h: SocketHandlers) {}

  get alive(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  start(): void { this.stopped = false; this.connect(); }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.clearPing();
    const ws = this.ws; this.ws = null;
    if (ws) { ws.removeAllListeners(); ws.on('error', () => {}); ws.terminate(); }
    this.openSince = null;
  }

  private connect(): void {
    if (this.stopped) return;
    const ws = new WebSocket(this.url, { handshakeTimeout: 15_000 });
    this.ws = ws;
    ws.on('open', () => {
      this.attempt = 0; this.openSince = Date.now();
      log.info('socket open', { socket: this.label });
      this.startPing(ws);
      this.h.onOpen?.();
    });
    ws.on('message', raw => {
      this.lastMessageAt = Date.now();
      let parsed: unknown;
      try { parsed = JSON.parse(raw.toString()); } catch { return; }
      this.h.onMessage(parsed);
    });
    ws.on('pong', () => { this.awaitingPong = false; });
    ws.on('error', e => log.warn('socket error', { socket: this.label, error: errText(e) }));
    ws.on('close', code => {
      if (this.ws !== ws) return;
      this.clearPing(); this.ws = null; this.openSince = null;
      this.h.onClose?.();
      if (this.stopped) return;
      const delay = Math.min(30_000, 1000 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
      this.attempt = Math.min(this.attempt + 1, 6); this.reconnects++;
      log.warn('socket closed, reconnecting', { socket: this.label, code, delayMs: Math.round(delay) });
      this.retryTimer = setTimeout(() => this.connect(), delay);
    });
  }

  private startPing(ws: WebSocket): void {
    this.clearPing(); this.awaitingPong = false;
    this.pingTimer = setInterval(() => {
      if (this.awaitingPong) { log.warn('socket ping timeout', { socket: this.label }); ws.terminate(); return; }
      this.awaitingPong = true;
      try { ws.ping(); } catch { ws.terminate(); }
    }, 15_000);
  }

  private clearPing(): void { if (this.pingTimer) clearInterval(this.pingTimer); this.pingTimer = null; }
}
