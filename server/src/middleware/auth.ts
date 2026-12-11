import type { Request, Response, NextFunction } from 'express';
import { verifyToken, hasCustomPassword } from '../services/auth.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireSession/requireAuth on success; the error handler shows such a caller a 5xx message. */
      authenticated?: boolean;
    }
  }
}

export const COOKIE_NAME = 'webobsidian_token';

/**
 * Require a valid session cookie, whatever the password state. Only the routes a
 * session still on the default password needs (change it, learn that it must)
 * use this; everything else uses requireAuth.
 */
export async function requireSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[COOKIE_NAME] || bearer(req);
  if (token && (await verifyToken(token))) {
    req.authenticated = true; // the error handler shows this caller a 5xx message (#25)
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized' });
}

/**
 * Require a valid session cookie for web/session routes. While the instance is
 * still on the default password (123456) a session may only change it: the
 * forced change is enforced here, not only by the UI, so a client that skips the
 * UI (curl, a script) gets nothing from the default password but the change.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const access = await sessionAccess(req.cookies?.[COOKIE_NAME] || bearer(req));
  if (access === 'unauthorized') {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (access === 'mustChangePassword') {
    res.status(403).json({ error: 'Change the default password first', mustChangePassword: true });
    return;
  }
  req.authenticated = true; // the error handler shows this caller a 5xx message (#25)
  next();
}

/**
 * What a session token may reach: nothing, only the default-password change, or
 * everything. requireAuth and the /ws upgrade both gate on this, so they cannot drift.
 */
export async function sessionAccess(
  token: string | undefined,
): Promise<'unauthorized' | 'mustChangePassword' | 'ok'> {
  if (!token || !(await verifyToken(token))) return 'unauthorized';
  return (await hasCustomPassword()) ? 'ok' : 'mustChangePassword';
}

function bearer(req: Request): string | undefined {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  return undefined;
}
