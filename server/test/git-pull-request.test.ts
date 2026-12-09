import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#17 through the real POST /api/git/pull-request, against a
// real vault repo and a real (bare) origin: opening a PR must leave the user's
// pending edits in the vault exactly as they were, when it succeeds and when it
// fails. Only the GitHub REST call is faked; git runs for real.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-gitpr-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
const root = process.env.VAULT_PATH;
const origin = path.join(dir, 'origin.git');
mkdirSync(root, { recursive: true });

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
sh(dir, 'init', '-q', '--bare', '-b', 'main', origin);
sh(root, 'init', '-q', '-b', 'main');
sh(root, 'config', 'user.name', 'test');
sh(root, 'config', 'user.email', 'test@localhost');
mkdirSync(path.join(root, 'notes'));
writeFileSync(path.join(root, 'notes', 'a.md'), '# A\n');
writeFileSync(path.join(root, 'notes', 'b.md'), '# B\n');
writeFileSync(path.join(root, 'notes', 'c.md'), '# C\n');
sh(root, 'add', '.');
sh(root, 'commit', '-q', '-m', 'base');
sh(root, 'remote', 'add', 'origin', origin);
sh(root, 'push', '-q', 'origin', 'main');
const baseSha = sh(root, 'rev-parse', 'HEAD');

// The service pushes to the authenticated github.com URL; send it to the local bare repo.
const REMOTE = 'https://github.com/acme/notes.git';
const AUTHED = 'https://ghp_test@github.com/acme/notes.git';
sh(root, 'config', `url.${origin}.insteadOf`, AUTHED);
const rejectHook = path.join(origin, 'hooks', 'pre-receive');

const settings = await import('../src/services/settings.js');
const auth = await import('../src/services/auth.js');
const { gitRouter } = await import('../src/routes/git.js');
const { serve } = await import('./helpers/http.js');

await settings.updateSettings((d) => {
  d.git.enabled = true;
  d.git.remote = REMOTE;
  d.git.token = 'ghp_test';
  d.git.branch = 'main';
  d.git.lfsPatterns = [];
});
await auth.setUserPassword('a-real-password');
const token = await auth.issueToken();
const srv = await serve([['/api/git', gitRouter]]);
after(() => srv.close());

const pulls: { head: string; base: string; title: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith('https://api.github.com/')) {
    pulls.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ html_url: 'https://github.com/acme/notes/pull/7', number: 7 }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return realFetch(input, init);
}) as typeof fetch;

const openPr = (title: string) =>
  fetch(`${srv.base}/api/git/pull-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title }),
  });

/** Every file in the vault (not .git) with its bytes, plus git's view of the index and HEAD. */
function snapshot() {
  const files: Record<string, string> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (d === root && name === '.git') continue;
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else files[path.relative(root, p)] = readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return {
    files,
    status: sh(root, 'status', '--porcelain=v1', '-uall'),
    staged: sh(root, 'diff', '--cached'),
    head: sh(root, 'symbolic-ref', 'HEAD'),
    headSha: sh(root, 'rev-parse', 'HEAD'),
  };
}

const webobsidianBranches = () => sh(root, 'branch', '--list', 'webobsidian/*').split('\n').filter(Boolean);
const worktrees = () => sh(root, 'worktree', 'list').split('\n').length;

/** Reset the vault to the base commit, then leave the user's pending work in it:
 *  an edit, a staged edit, a new note and a staged deletion. */
function makePending() {
  sh(root, 'reset', '-q', '--hard', baseSha);
  sh(root, 'clean', '-q', '-fd');
  writeFileSync(path.join(root, 'notes', 'a.md'), '# A\n\nedited, not yet committed\n');
  writeFileSync(path.join(root, 'notes', 'b.md'), '# B\n\nstaged\n');
  sh(root, 'add', 'notes/b.md');
  writeFileSync(path.join(root, 'notes', 'new.md'), '# New\n');
  sh(root, 'rm', '-q', 'notes/c.md');
  return snapshot();
}

test('no pending changes is a 400 that touches nothing__control', async () => {
  const before = snapshot();
  assert.equal(before.status, '');
  const branches = webobsidianBranches();
  const res = await openPr('Nothing');
  assert.equal(res.status, 400);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(webobsidianBranches(), branches);
  assert.equal(pulls.length, 0);
});

test('a pull request leaves the pending edits in the vault, and carries them on its branch', async () => {
  const pending = makePending();
  const res = await openPr('My edits');
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { url: 'https://github.com/acme/notes/pull/7', number: 7 });

  assert.deepEqual(snapshot(), pending);
  assert.equal(sh(root, 'rev-parse', 'main'), baseSha);

  assert.equal(pulls.length, 1);
  const { head, base, title } = pulls[0];
  assert.equal(base, 'main');
  assert.equal(title, 'My edits');
  assert.match(head, /^webobsidian\/\d+$/);
  const show = (p: string) => sh(origin, 'show', `${head}:${p}`);
  assert.equal(show('notes/a.md'), '# A\n\nedited, not yet committed');
  assert.equal(show('notes/b.md'), '# B\n\nstaged');
  assert.equal(show('notes/new.md'), '# New');
  assert.equal(sh(origin, 'ls-tree', '-r', '--name-only', head), 'notes/a.md\nnotes/b.md\nnotes/new.md');
  assert.equal(sh(origin, 'rev-parse', `${head}^`), baseSha);
  assert.equal(sh(origin, 'rev-parse', 'main'), baseSha);
  assert.equal(worktrees(), 1);
});

test('a pull request whose push fails leaves the pending edits in the vault', async () => {
  const pending = makePending();
  const branches = webobsidianBranches();
  writeFileSync(rejectHook, '#!/bin/sh\necho rejected by test >&2\nexit 1\n', { mode: 0o755 });
  try {
    const res = await openPr('Doomed');
    assert.notEqual(res.status, 200);
    assert.deepEqual(snapshot(), pending);
    assert.deepEqual(webobsidianBranches(), branches);
    assert.equal(worktrees(), 1);
    assert.equal(pulls.length, 1); // only the first test's
  } finally {
    rmSync(rejectHook);
  }
});
