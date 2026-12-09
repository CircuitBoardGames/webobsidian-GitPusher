import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Review M1: POST /auth/login applied `vaultPath` before issuing the session, so
// anyone who knew the first-run password (once a known 123456) could repoint a fresh instance at another folder under
// the allowed roots, and GET /auth/browse listed folders with no auth at all.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-vaultpick-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vaults', 'v1');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });
const other = path.join(dir, 'vaults', 'other');
mkdirSync(other, { recursive: true });

const { authRouter } = await import('../src/routes/auth.js');
const auth = await import('../src/services/auth.js');
const settings = await import('../src/services/settings.js');
const { serve } = await import('./helpers/http.js');
const first = (await auth.ensureInitialPassword())!;

const srv = await serve([['/auth', authRouter]]);
after(() => srv.close());

const login = (body: unknown) =>
  fetch(`${srv.base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const vaultPath = async () => (await settings.getSettings()).vault.path;

test('logging in with the first-run password cannot move the vault', async () => {
  const before = await vaultPath();
  const res = await login({ password: first, vaultPath: other });
  assert.equal(res.status, 403);
  assert.match(((await res.json()) as { error: string }).error, /own password/);
  assert.equal(await vaultPath(), before);
});

test('the pre-auth folder browser lists nothing while on the first-run password', async () => {
  const res = await fetch(`${srv.base}/auth/browse`);
  assert.equal(res.status, 403);
  assert.doesNotMatch(await res.text(), /other/);
});

test('logging in with the first-run password and no vault path still works__control', async () => {
  assert.equal((await login({ password: first })).status, 200);
});

test('once the password is the owner\'s, the login vault pick and browser work__control', async () => {
  await auth.setUserPassword('a-real-password');
  const browse = await fetch(`${srv.base}/auth/browse`);
  assert.equal(browse.status, 200);
  const res = await login({ password: 'a-real-password', vaultPath: other });
  assert.equal(res.status, 200);
  assert.equal(await vaultPath(), other);
});
