import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#13: no known default password, and loopback unless told otherwise. A fresh install
// generates its first password, keeps only its hash, leaves it in a 0600 file until the owner replaces it,
// and never generates twice. The tests run in order on one data dir.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-firstrun-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
delete process.env.HOST;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

// Imported after the env is set: config.ts reads it at load.
const { config } = await import('../src/config.js');
const auth = await import('../src/services/auth.js');
const settings = await import('../src/services/settings.js');

let first = '';

test('the server listens on loopback unless HOST says otherwise', () => {
  assert.equal(config.host, '127.0.0.1');
});

test('123456 does not log in to a fresh install', async () => {
  assert.equal(await auth.checkPassword('123456'), false);
});

test('the first start generates a password, stores only its hash, and writes it 0600', async () => {
  first = (await auth.ensureInitialPassword()) ?? '';
  assert.ok(first.length >= 20, `generated password too short: ${first.length}`);
  const s = await settings.getSettings();
  assert.ok(s.auth.userPasswordHash.startsWith('scrypt$'));
  assert.ok(!s.auth.userPasswordHash.includes(first));
  assert.equal(s.auth.generatedPassword, true);
  assert.equal(readFileSync(auth.INITIAL_PASSWORD_FILE, 'utf8'), `${first}\n`);
  assert.equal(statSync(auth.INITIAL_PASSWORD_FILE).mode & 0o777, 0o600);
  assert.ok(!readFileSync(path.join(process.env.DATA_DIR!, 'settings.json'), 'utf8').includes(first));
});

test('the generated password logs in, still 123456 does not, and the owner must change it', async () => {
  assert.equal(await auth.checkPassword(first), true);
  assert.equal(await auth.checkPassword('123456'), false);
  assert.equal(await auth.hasCustomPassword(), false);
});

test('a second start does not generate again', async () => {
  const before = (await settings.getSettings()).auth.userPasswordHash;
  assert.equal(await auth.ensureInitialPassword(), null);
  assert.equal((await settings.getSettings()).auth.userPasswordHash, before);
  assert.equal(readFileSync(auth.INITIAL_PASSWORD_FILE, 'utf8'), `${first}\n`);
});

test('changing it makes the password the owner\'s and deletes the file', async () => {
  await auth.changePassword(first, 'the-owners-own');
  assert.equal(await auth.hasCustomPassword(), true);
  assert.equal((await settings.getSettings()).auth.generatedPassword, false);
  assert.equal(existsSync(auth.INITIAL_PASSWORD_FILE), false);
  assert.equal(await auth.checkPassword(first), false);
  assert.equal(await auth.ensureInitialPassword(), null);
});
