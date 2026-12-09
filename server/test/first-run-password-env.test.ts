import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#13: WEBOBSIDIAN_PASSWORD wins over generation (the desktop app sets one), and HOST
// still chooses the bind.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-firstrun-env-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
process.env.WEBOBSIDIAN_PASSWORD = 'chosen-by-the-operator';
process.env.HOST = '0.0.0.0';
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const { config } = await import('../src/config.js');
const auth = await import('../src/services/auth.js');
const settings = await import('../src/services/settings.js');

test('HOST still sets the bind__control', () => {
  assert.equal(config.host, '0.0.0.0');
});

test('with WEBOBSIDIAN_PASSWORD set, nothing is generated and it logs in', async () => {
  assert.equal(await auth.ensureInitialPassword(), null);
  assert.equal(existsSync(auth.INITIAL_PASSWORD_FILE), false);
  const s = await settings.getSettings();
  assert.equal(s.auth.userPasswordHash, '');
  assert.equal(s.auth.generatedPassword, false);
  assert.equal(await auth.checkPassword('chosen-by-the-operator'), true);
  assert.equal(await auth.checkPassword('123456'), false);
});
