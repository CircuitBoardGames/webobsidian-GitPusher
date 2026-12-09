// Mount the real routers the way src/index.ts does (JSON body, cookie parser, error
// handler) on an ephemeral port, so a test drives the route wiring and not only the
// helpers behind it. Import this after the test has set DATA_DIR/VAULT_PATH.
import express, { type Router } from 'express';
import cookieParser from 'cookie-parser';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { errorHandler } from '../../src/middleware/error.js';

export interface Served {
  base: string;
  server: http.Server;
  close(): Promise<void>;
}

export async function serve(mounts: [string, Router][], setup?: (server: http.Server) => void): Promise<Served> {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  for (const [at, router] of mounts) app.use(at, router);
  app.use(errorHandler);
  const server = http.createServer(app);
  setup?.(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    server,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The `webobsidian_token=...` pair from a response's Set-Cookie, ready for a Cookie header. */
export function sessionCookie(res: Response): string | undefined {
  for (const c of res.headers.getSetCookie()) {
    const m = /^(webobsidian_token=[^;]+)/.exec(c);
    if (m) return m[1];
  }
  return undefined;
}

/** Attempt a WebSocket upgrade of `${base}/ws`; resolves with the HTTP status (101 on success). */
export function wsUpgrade(base: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}/ws`, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        ...headers,
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(res.statusCode ?? 0);
    });
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}
