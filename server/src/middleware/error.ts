import { STATUS_CODES } from 'node:http';
import type { Request, Response, NextFunction } from 'express';
import { redactUrlCreds } from '../lib/redact.js';

/** Wrap async route handlers so rejections hit the error middleware. */
export function asyncHandler<T>(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<T>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res, next).catch(next);
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction): void {
  const status = err?.status ?? 500;
  // Redact any URL-embedded credentials (e.g. a Git PAT baked into an
  // authenticated remote URL) before this message hits the client OR the logs.
  const message = redactUrlCreds(err?.message ?? 'Internal Server Error');
  if (status >= 500) console.error('[error]', message, err?.stack ? `\n${redactUrlCreds(err.stack)}` : '');
  // A 5xx message is internal detail: a filesystem path, a git command's stderr. The signed-in owner (or an
  // API key) gets it, because it is how they learn why a sync failed; a caller that never authenticated gets
  // only the status (webobsidian-GitPusher#25). A 4xx message is written for the caller and passes, unless it is a
  // Node system error (it has a `syscall`, e.g. the SPA fallback's sendFile ENOENT 404): that names a server path.
  const trusted = req.authenticated === true || req.apiKey !== undefined;
  const internal = status >= 500 || typeof err?.syscall === 'string';
  res.status(status).json({ error: internal && !trusted ? (STATUS_CODES[status] ?? 'Error') : message });
}
