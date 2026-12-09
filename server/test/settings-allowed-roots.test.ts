import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#15: the roots a vault path is checked against came from the
// same request body, so `{"vault":{"path":"/","allowedRoots":["/"]}}` passed.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-roots-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vaults/v1');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });
mkdirSync(path.join(dir, 'vaults', 'v2'), { recursive: true });

const settings = await import('../src/services/settings.js');

test('roots in the request do not authorize the path in it', async () => {
  const body: any = { path: '/', allowedRoots: ['/'] };
  await assert.rejects(settings.assertVaultPathAllowed(body), /outside the allowed roots/);
});

test('a request cannot widen the allowed roots', async () => {
  const cap = await settings.effectiveRoots();
  assert.throws(() => settings.assertRootsWithin(['/'], cap), /narrowed/);
  assert.throws(() => settings.assertRootsWithin([path.dirname(dir)], cap), /narrowed/);
});

test('narrowing to the vault, then dropping its cover, cannot climb a level', async () => {
  // Vault at a root, roots narrowed below it: ensureVaultBrowsable re-adds the
  // vault's parent, which must not get past the cap either.
  const cap = await settings.effectiveRoots();
  const d: any = { vault: { path: path.join(dir, 'vaults'), allowedRoots: [path.join(dir, 'vaults', 'v1')] } };
  settings.ensureVaultBrowsable(d);
  assert.throws(() => settings.assertRootsWithin(d.vault.allowedRoots, cap), /narrowed/);
});

test('narrowing the roots is allowed', async () => {
  const cap = await settings.effectiveRoots();
  assert.doesNotThrow(() => settings.assertRootsWithin([path.join(dir, 'vaults', 'v1')], cap));
});

test('a vault path under the persisted roots is allowed__control', async () => {
  await settings.assertVaultPathAllowed({ path: path.join(dir, 'vaults', 'v2') });
});
