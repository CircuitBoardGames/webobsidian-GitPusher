import type http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { COOKIE_NAME, sessionAccess } from './middleware/auth.js';
import { setBroadcaster, setStaleSessionReaper } from './services/realtime.js';

// --- WebSocket: broadcast filesystem & UI-state events to connected clients ----
// Auth-gated: the WS stream leaks vault structure (paths of created/changed/deleted
// files), so the upgrade is rejected unless the request carries a session that
// requireAuth would accept. Kept out of index.ts so tests can mount it on a bare
// http.Server.
export function setupWebsocket(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  const tokens = new WeakMap<WebSocket, string>();

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '', 'http://localhost').pathname;
    } catch {
      pathname = '';
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const token = cookieValue(req.headers.cookie, COOKIE_NAME) ?? bearerToken(req.headers.authorization);
    void (async () => {
      // Same gate as requireAuth: no live updates until the default password is changed.
      if ((await sessionAccess(token)) !== 'ok') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        tokens.set(ws, token!);
        wss.emit('connection', ws, req);
      });
    })();
  });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'hello' }));
  });
  // After a password change: a socket opened by a session that no longer verifies
  // is closed (1008); the client reconnects with its new cookie.
  setStaleSessionReaper(async () => {
    for (const client of wss.clients) {
      const token = tokens.get(client);
      if (!token || (await sessionAccess(token)) !== 'ok') client.close(1008, 'Session expired');
    }
  });
  setBroadcaster((msg) => {
    const data = JSON.stringify(msg);
    for (const client of wss.clients) {
      if (client.readyState === 1) client.send(data);
    }
  });
  return wss;
}

/** Parse a single cookie value out of a raw `Cookie:` header (no cookie-parser on upgrade). */
function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return undefined;
}

function bearerToken(header: string | undefined): string | undefined {
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}
