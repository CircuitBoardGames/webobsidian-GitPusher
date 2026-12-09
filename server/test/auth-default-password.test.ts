import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// webobsidian-GitPusher#13/#14: a session minted from the generated first-run password must
// not reach the API until the owner sets their own; the forced change used to live only in the
// React client, and the first password used to be a known 123456.
const dir = mkdtempSync(path.join(tmpdir(), 'wo-auth-'));
process.env.DATA_DIR = path.join(dir, 'data');
process.env.VAULT_PATH = path.join(dir, 'vault');
delete process.env.ALLOWED_ROOTS;
delete process.env.WEBOBSIDIAN_PASSWORD;
mkdirSync(process.env.VAULT_PATH, { recursive: true });

// Imported after the env is set: config.ts reads it at load.
const auth = await import('../src/services/auth.js');
const mw = await import('../src/middleware/auth.js');
const first = (await auth.ensureInitialPassword())!;

type Outcome = { next: boolean; status?: number; body?: any };

function run(handler: any, token: string): Promise<Outcome> {
  return new Promise((resolve) => {
    const req = { cookies: {}, headers: { authorization: `Bearer ${token}` } };
    const res = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: any) {
        resolve({ next: false, status: this.statusCode, body });
        return this;
      },
    };
    void handler(req, res, () => resolve({ next: true }));
  });
}

test('a session on the default password is refused by requireAuth', async () => {
  assert.equal(await auth.checkPassword(first), true);
  const token = await auth.issueToken();
  const out = await run(mw.requireAuth, token);
  assert.equal(out.next, false, 'the default password must not open the API');
  assert.equal(out.status, 403);
  assert.equal(out.body?.mustChangePassword, true);
});

test('a session on the default password can still reach the password change', async () => {
  const token = await auth.issueToken();
  const out = await run(mw.requireSession, token);
  assert.equal(out.next, true);
});

test('a session minted on the default password is refused after the change', async () => {
  // Whoever logged in with the first-run password before the owner changed it must not keep a
  // 30-day session past the change (review H1).
  const token = await auth.issueToken();
  await auth.setUserPassword('a-real-password');
  assert.equal(await auth.checkPassword(first), false);
  const out = await run(mw.requireAuth, token);
  assert.equal(out.next, false);
  assert.equal(out.status, 401);
  assert.equal((await run(mw.requireSession, token)).next, false);
});

test('a session minted before a later change is refused too', async () => {
  const token = await auth.issueToken();
  assert.equal((await run(mw.requireAuth, token)).next, true);
  await auth.setUserPassword('another-password');
  assert.equal((await run(mw.requireAuth, token)).status, 401);
});

test('a session minted after the change passes requireAuth__control', async () => {
  const token = await auth.issueToken();
  const out = await run(mw.requireAuth, token);
  assert.equal(out.next, true);
});

test('a forged token is refused__control', async () => {
  const out = await run(mw.requireAuth, 'not-a-jwt');
  assert.equal(out.next, false);
  assert.equal(out.status, 401);
});

test('the loser of two racing password changes gets no session that outlives the winner', async () => {
  // Review r2 M1: change-password signed the caller's new cookie from whatever password was
  // current when it signed, so a first-password holder racing the owner's change kept a working
  // 30-day session under the owner's password. The cookie must name the password its own
  // call wrote: here the owner's change lands between the loser's write and its signing.
  await auth.setUserPassword('race-start-password');
  const loserWrote = await auth.changePassword('race-start-password', 'loser-password');
  await auth.setUserPassword('owner-final-password');
  const token = await auth.issueToken(loserWrote);
  assert.equal((await run(mw.requireAuth, token)).status, 401);
  assert.equal((await run(mw.requireSession, token)).next, false);
});
