import { test, after } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#13/#14 over HTTP: a session from the default password, held
// by the real authRouter, a real requireAuth router (settings) and the real /ws
// upgrade. The tests run in order: log in on the generated first-run password, probe, change the password,
// then check that the session from before the change is dead (review H1).
const dir = mkdtempSync(path.join(tmpdir(), 'wo-authroutes-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const { authRouter } = await import('../src/routes/auth.js');
const { settingsRouter } = await import('../src/routes/settings.js');
const { setupWebsocket } = await import('../src/ws.js');
const { serve, sessionCookie, wsUpgrade } = await import('./helpers/http.js');
const { WebSocket } = await import('ws');
const first = (await (await import('../src/services/auth.js')).ensureInitialPassword())!;

const srv = await serve(
  [
    ['/auth', authRouter],
    ['/api/settings', settingsRouter],
  ],
  setupWebsocket,
);
after(() => srv.close());

const post = (p: string, body: unknown, cookie?: string) =>
  fetch(`${srv.base}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
const get = (p: string, cookie?: string) => fetch(`${srv.base}${p}`, { headers: cookie ? { Cookie: cookie } : {} });

let defaultSession = '';
let renewed = '';

test('the default password logs in, and says it must be changed', async () => {
  const res = await post('/auth/login', { password: first });
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { mustChangePassword: boolean }).mustChangePassword, true);
  defaultSession = sessionCookie(res) ?? '';
  assert.ok(defaultSession);
});

test('a requireAuth router refuses the default-password session', async () => {
  const res = await get('/api/settings', defaultSession);
  assert.equal(res.status, 403);
  assert.equal(((await res.json()) as { mustChangePassword: boolean }).mustChangePassword, true);
});

test('/ws refuses the default-password session', async () => {
  assert.equal(await wsUpgrade(srv.base, { Cookie: defaultSession }), 401);
});

test('/auth/me answers the default-password session', async () => {
  const res = await get('/auth/me', defaultSession);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { authenticated: true, mustChangePassword: true });
});

test('/auth/change-password accepts the default-password session and hands back a new one', async () => {
  const res = await post('/auth/change-password', { currentPassword: first, newPassword: 'a-real-password' }, defaultSession);
  assert.equal(res.status, 200);
  renewed = sessionCookie(res) ?? '';
  assert.ok(renewed);
  assert.notEqual(renewed, defaultSession);
});

test('the session from before the change is refused everywhere after it', async () => {
  assert.equal((await get('/api/settings', defaultSession)).status, 401);
  assert.equal((await get('/auth/me', defaultSession)).status, 401);
  assert.equal(await wsUpgrade(srv.base, { Cookie: defaultSession }), 401);
  const again = await post('/auth/change-password', { currentPassword: 'a-real-password', newPassword: 'attacker-pw' }, defaultSession);
  assert.equal(again.status, 401);
});

test('the session the change hands back reaches the API and /ws', async () => {
  assert.equal((await get('/api/settings', renewed)).status, 200);
  assert.equal(await wsUpgrade(srv.base, { Cookie: renewed }), 101);
});

test('a socket opened before a password change is closed by it', async () => {
  const sock = new WebSocket(`${srv.base.replace(/^http/, 'ws')}/ws`, { headers: { Cookie: renewed } });
  try {
    await once(sock, 'open');
    const closed = once(sock, 'close').then(([code]) => code);
    const res = await post('/auth/change-password', { currentPassword: 'a-real-password', newPassword: 'second-password' }, renewed);
    assert.equal(res.status, 200);
    renewed = sessionCookie(res)!;
    const timeout = new Promise((resolve) => setTimeout(() => resolve('still open after 5s'), 5000).unref());
    assert.equal(await Promise.race([closed, timeout]), 1008);
  } finally {
    sock.terminate();
  }
});

test('after the change a fresh login reaches the API and /ws__control', async () => {
  const login = await post('/auth/login', { password: 'second-password' });
  assert.equal(login.status, 200);
  const session = sessionCookie(login)!;
  assert.equal((await get('/api/settings', session)).status, 200);
  assert.equal(await wsUpgrade(srv.base, { Cookie: session }), 101);
  assert.equal((await get('/api/settings', renewed)).status, 200);
});

test('no session gets nothing__control', async () => {
  assert.equal((await get('/api/settings')).status, 401);
  assert.equal((await get('/auth/me')).status, 401);
  assert.equal(await wsUpgrade(srv.base), 401);
});
