import type { APIRoute } from 'astro';
import https from 'node:https';
// @ts-ignore -- types optional (@types/ws)
import WebSocket from 'ws';
import { getSecret } from 'astro:env/server';

// Server bridge: provider WebSocket (needs an Authorization handshake header, which browsers can't send)
// -> Server-Sent Events for the browser. The token never leaves the server.
const FEED = 'wss://ws-prices.indstocks.com/api/v1/ws/prices';

// Same dev-only corporate-proxy TLS workaround as history.ts.
const agent = import.meta.env.DEV ? new https.Agent({ rejectUnauthorized: false }) : undefined;

export const GET: APIRoute = async ({ url, request }) => {
  const token = getSecret('INDTOKEN');
  const scrip = url.searchParams.get('scrip-codes') ?? '';
  if (!token) return new Response('INDTOKEN is not set on the server', { status: 500 });
  const m = /^([A-Z]+)_(\d+)$/i.exec(scrip);
  if (!m) return new Response('Invalid scrip-codes', { status: 400 });
  const instrument = `${m[1].toUpperCase()}:${m[2]}`; // NSE_2885 -> NSE:2885

  const enc = new TextEncoder();
  let ws: any = null;
  let keep: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const send = (s: string) => {
        try { controller.enqueue(enc.encode(s)); } catch { /* client gone */ }
      };
      const stop = () => {
        clearInterval(keep);
        try { ws?.close(); } catch { /* already closed */ }
        try { controller.close(); } catch { /* already closed */ }
      };
      const down = (why: string) => { send(`event: down\ndata: ${why.replace(/\s+/g, ' ')}\n\n`); stop(); };

      ws = new WebSocket(FEED, { headers: { Authorization: token }, agent });
      ws.on('open', () => ws.send(JSON.stringify({ action: 'subscribe', mode: 'ltp', instruments: [instrument] })));
      ws.on('message', (raw: any) => {
        try {
          let msg: any = JSON.parse(String(raw));
          if (typeof msg === 'string') msg = JSON.parse(msg); // some frames are double-encoded
          const ltp = msg?.data?.ltp;
          if (msg?.mode === 'ltp' && typeof ltp === 'number') {
            send(`data: ${JSON.stringify({ ts: msg.timestamp ?? Date.now(), ltp })}\n\n`);
          }
        } catch { /* heartbeat / unknown frame */ }
      });
      ws.on('unexpected-response', (_req: any, res: any) => down(`HTTP ${res.statusCode} ${res.statusMessage ?? ''}`));
      ws.on('error', (e: any) => down(`${e?.code ?? ''} ${e?.message ?? 'error'}`));
      ws.on('close', (code: number, reason: any) => down(`closed ${code} ${String(reason ?? '')}`));

      keep = setInterval(() => send(': keep-alive\n\n'), 20000);
      request.signal.addEventListener('abort', stop);
    },
    cancel() {
      clearInterval(keep);
      try { ws?.close(); } catch { /* already closed */ }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
  });
};
