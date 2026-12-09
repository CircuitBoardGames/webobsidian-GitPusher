import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#12, through the real agentRouter: each of the four
// /api/v1/notes/* verbs must refuse a non-note path itself. agent-note-path.test.ts
// covers the helper; this file fails when any one route stops calling it.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-agentroutes-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
const root = process.env.VAULT_PATH;
mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true });
const WORKFLOW = '.github/workflows/ci.yml';
const ORIGINAL = 'on: push\n';
writeFileSync(path.join(root, WORKFLOW), ORIGINAL);

const { agentRouter } = await import('../src/routes/agent.js');
const { createKey } = await import('../src/services/apikeys.js');
const { serve } = await import('./helpers/http.js');

const { raw: key } = await createKey('test', ['read', 'write', 'search']);
const srv = await serve([['/api/v1', agentRouter]]);
after(() => srv.close());

const call = (method: string, rel: string, body?: unknown) =>
  fetch(`${srv.base}/api/v1/notes/${rel}`, {
    method,
    headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const workflowIntact = () => readFileSync(path.join(root, WORKFLOW), 'utf8') === ORIGINAL;

test('GET /notes/* refuses a non-note path', async () => {
  const res = await call('GET', WORKFLOW);
  assert.equal(res.status, 403);
  assert.doesNotMatch(await res.text(), /on: push/);
});

test('PUT /notes/* refuses a non-note path', async () => {
  const res = await call('PUT', WORKFLOW, { content: 'on: pull_request_target\n' });
  assert.equal(res.status, 403);
  assert.ok(workflowIntact());
  assert.equal((await call('PUT', '.obsidian/plugins/x/main.js', { content: 'x' })).status, 403);
  assert.equal(existsSync(path.join(root, '.obsidian')), false);
});

test('PATCH /notes/* refuses a non-note path', async () => {
  const res = await call('PATCH', WORKFLOW, { append: 'jobs: {}\n' });
  assert.equal(res.status, 403);
  assert.ok(workflowIntact());
});

test('DELETE /notes/* refuses a non-note path', async () => {
  const res = await call('DELETE', WORKFLOW);
  assert.equal(res.status, 403);
  assert.ok(workflowIntact());
});

test('the four verbs still work on a note__control', async () => {
  assert.equal((await call('PUT', 'Agent/a.md', { content: '# a\n' })).status, 200);
  assert.equal((await call('PATCH', 'Agent/a.md', { append: 'more\n' })).status, 200);
  const got = await call('GET', 'Agent/a.md');
  assert.equal(got.status, 200);
  assert.equal(((await got.json()) as { content: string }).content, '# a\nmore\n');
  assert.equal((await call('DELETE', 'Agent/a.md')).status, 200);
  assert.equal(existsSync(path.join(root, 'Agent', 'a.md')), false);
});
