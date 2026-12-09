import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#15 through the real PUT /api/settings: a request may narrow
// the allowed roots, never widen them. settings-allowed-roots.test.ts covers the
// helpers; this file fails when the route stops calling them.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-settingsroute-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vaults', 'v1');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });
mkdirSync(path.join(dir, 'vaults', 'v2'), { recursive: true });

const { settingsRouter } = await import('../src/routes/settings.js');
const auth = await import('../src/services/auth.js');
const settings = await import('../src/services/settings.js');
const { serve } = await import('./helpers/http.js');

await auth.setUserPassword('a-real-password');
const token = await auth.issueToken();
const srv = await serve([['/api/settings', settingsRouter]]);
after(() => srv.close());

const put = (body: unknown) =>
  fetch(`${srv.base}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
const roots = async () => (await settings.getSettings()).vault.allowedRoots;

test('PUT /api/settings cannot widen the allowed roots', async () => {
  const before = await roots();
  const res = await put({ vault: { allowedRoots: ['/'] } });
  assert.equal(res.status, 403);
  assert.deepEqual(await roots(), before);
});

test('PUT /api/settings cannot authorize its own vault path with its own roots', async () => {
  const before = await settings.getSettings();
  const res = await put({ vault: { path: '/', allowedRoots: ['/'] } });
  assert.equal(res.status, 403);
  const now = await settings.getSettings();
  assert.equal(now.vault.path, before.vault.path);
  assert.deepEqual(now.vault.allowedRoots, before.vault.allowedRoots);
});

test('PUT /api/settings can narrow the roots and move the vault within them__control', async () => {
  const v2 = path.join(dir, 'vaults', 'v2');
  const res = await put({ vault: { path: v2, allowedRoots: [path.join(dir, 'vaults')] } });
  assert.equal(res.status, 200);
  assert.equal((await settings.getSettings()).vault.path, v2);
  assert.deepEqual(await roots(), [path.join(dir, 'vaults')]);
});
