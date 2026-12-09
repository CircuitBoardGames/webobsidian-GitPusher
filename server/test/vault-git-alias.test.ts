import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#16 review M3: the desktop app runs the same server on NTFS
// and APFS, where names other than `.git` open the vault's `.git` directory.
// Linux has no such aliases, so this pins the name check, not the filesystem.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-gitalias-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const vault = await import('../src/services/vault.js');

test('Windows and macOS aliases of .git are refused', async () => {
  for (const seg of [
    '.git.', // NTFS drops trailing dots
    '.git ', // and trailing spaces
    '.GIT. .',
    'GIT~1', // 8.3 short name
    'git~2',
    '.git::$INDEX_ALLOCATION', // NTFS alternate data stream of the directory
    '.git:',
    '.g‌it', // HFS+/APFS ignore zero-width code points
    '﻿.git',
  ]) {
    await assert.rejects(vault.resolveInVault(`${seg}/hooks/post-merge`), /not allowed/, JSON.stringify(seg));
    await assert.rejects(vault.resolveInVault(`notes/${seg}/config`), /not allowed/, JSON.stringify(seg));
  }
});

test('names that only look like .git still resolve__control', async () => {
  for (const rel of ['.gitignore', '.git.md', 'notes/.github/x.md', 'my.git/a.md', 'git~notes/a.md', 'a.git/b']) {
    await assert.doesNotReject(vault.resolveInVault(rel), rel);
  }
});
