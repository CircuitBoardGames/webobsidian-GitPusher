import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#25: a 5xx message is internal detail (a path, a git command's stderr). A caller that never
// authenticated gets only "Internal Server Error"; the signed-in owner still gets the message, which is how they
// learn why a sync failed; and a 4xx message, written for the caller, always passes.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-errdisclosure-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const { Router } = await import('express');
const { authRouter } = await import('../src/routes/auth.js');
const { requireSession } = await import('../src/middleware/auth.js');
const { serve, sessionCookie } = await import('./helpers/http.js');
const first = (await (await import('../src/services/auth.js')).ensureInitialPassword())!;

const INTERNAL = 'ENOENT: no such file or directory, open /data/secret/settings.json';
const probe = Router();
probe.get('/open/boom', () => {
  throw new Error(INTERNAL);
});
probe.get('/open/bad', () => {
  throw Object.assign(new Error('Path not allowed'), { status: 400 });
});
probe.get('/open/enoent', () => {
  // The shape `res.sendFile` passes on for a missing file: a Node system error with a 404 status.
  throw Object.assign(new Error(INTERNAL), { code: 'ENOENT', syscall: 'stat', status: 404 });
});
probe.get('/owner/boom', requireSession, () => {
  throw new Error(INTERNAL);
});

const srv = await serve([
  ['/auth', authRouter],
  ['/probe', probe],
]);
after(() => srv.close());

const errorOf = async (p: string, cookie?: string) => {
  const res = await fetch(`${srv.base}${p}`, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, error: ((await res.json()) as { error: string }).error };
};

test('an unauthenticated 5xx carries no internal detail', async () => {
  assert.deepEqual(await errorOf('/probe/open/boom'), { status: 500, error: 'Internal Server Error' });
});

test('a 4xx message still reaches an unauthenticated caller', async () => {
  assert.deepEqual(await errorOf('/probe/open/bad'), { status: 400, error: 'Path not allowed' });
});

test('an unauthenticated 4xx from a system error carries no server path', async () => {
  assert.deepEqual(await errorOf('/probe/open/enoent'), { status: 404, error: 'Not Found' });
});

test('the signed-in owner still sees the 5xx message', async () => {
  const login = await fetch(`${srv.base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: first }),
  });
  const cookie = sessionCookie(login);
  assert.ok(cookie, `login gave no session (${login.status})`);
  assert.deepEqual(await errorOf('/probe/owner/boom', cookie), { status: 500, error: INTERNAL });
});
