import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#16: an in-vault symlink whose name is not `.git` but whose
// target is (`evil -> .git`) used to pass both the literal `.git` check and the
// realpath containment check, exposing .git/config (the PAT) to read and write.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-vault-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });
const root = process.env.VAULT_PATH!;
mkdirSync(path.join(root, '.git', 'hooks'), { recursive: true });
writeFileSync(path.join(root, '.git', 'config'), '[remote "origin"]\n\turl = https://token@example.invalid/r.git\n');
mkdirSync(path.join(root, 'notes'), { recursive: true });
writeFileSync(path.join(root, 'notes', 'a.md'), '# a\n');
symlinkSync('.git', path.join(root, 'evil'));
symlinkSync('../.git', path.join(root, 'notes', 'deep'));

const vault = await import('../src/services/vault.js');

test('reading .git/config through a symlink is refused', async () => {
  await assert.rejects(vault.readFileText('evil/config'), /not allowed/);
  await assert.rejects(vault.readFileText('notes/deep/config'), /not allowed/);
});

test('writing into .git through a symlink is refused', async () => {
  await assert.rejects(vault.writeFileText('evil/config', '[core]\n'), /not allowed/);
  await assert.rejects(vault.writeFileText('evil/hooks/post-merge', 'x'), /not allowed/);
  assert.equal(existsSync(path.join(root, '.git', 'hooks', 'post-merge')), false);
});

test('.git in another case is refused (case-insensitive filesystems)', async () => {
  await assert.rejects(vault.resolveInVault('.GIT/config'), /not allowed/);
});

test('a literal .git path is refused__control', async () => {
  await assert.rejects(vault.resolveInVault('.git/config'), /not allowed/);
});

test('an ordinary note still resolves__control', async () => {
  assert.equal(await vault.readFileText('notes/a.md'), '# a\n');
});
