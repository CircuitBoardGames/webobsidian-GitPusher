import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#30: the public share-password unlock is unauthenticated and each guess costs a scrypt
// verify, so it is throttled per client like login is, and in its own bucket.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-unlockthrottle-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

const { publicSharesRouter } = await import('../src/routes/shares.js');
const { authRouter } = await import('../src/routes/auth.js');
const { serve } = await import('./helpers/http.js');
await (await import('../src/services/auth.js')).ensureInitialPassword();

const srv = await serve([
  ['/public/shares', publicSharesRouter],
  ['/auth', authRouter],
]);
after(() => srv.close());

const post = (p: string, body: unknown) =>
  fetch(`${srv.base}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('the eleventh unlock guess in the window is refused before any password check', async () => {
  for (let i = 0; i < 10; i++) {
    const res = await post('/public/shares/no-such-share/unlock', { password: `guess-${i}` });
    assert.equal(res.status, 404, `attempt ${i + 1}`);
  }
  const res = await post('/public/shares/no-such-share/unlock', { password: 'guess-10' });
  assert.equal(res.status, 429);
  assert.ok(res.headers.get('retry-after'));
});

test('unlock guesses do not spend the login budget', async () => {
  const res = await post('/auth/login', { password: 'not-the-password' });
  assert.equal(res.status, 401);
});
