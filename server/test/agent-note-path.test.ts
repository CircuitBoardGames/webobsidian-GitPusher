import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#12: the agent notes API (/api/v1/notes/*) must not let a
// key write CI workflows, plugin code or git attributes that `git add .` pushes.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-agent-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const vault = await import('../src/services/vault.js');

test('the agent API refuses paths that are not notes', () => {
  for (const p of [
    '.github/workflows/evil.yml',
    '.forgejo/workflows/evil.yml',
    '.obsidian/plugins/x/main.js',
    '.obsidian/community-plugins.json',
    '.gitattributes',
    '.gitmodules',
    '.github/x.md',
    'Notes/.hidden/a.md',
    'Notes/evil.yml',
    'Notes/script.js',
    '',
  ]) {
    assert.throws(() => vault.assertAgentNotePath(p), /notes/, p);
  }
});

test('the agent API accepts notes', () => {
  for (const p of ['Welcome.md', 'Agent/Generated.md', 'Notes/Ideas.MARKDOWN']) {
    assert.doesNotThrow(() => vault.assertAgentNotePath(p), p);
  }
});
