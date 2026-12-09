import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAppUrl, isSafeExternalUrl, windowOpenHandler, willNavigateHandler } from '../src/external';

// webobsidian-GitPusher#11: the window-open handler handed every non-app URL to
// shell.openExternal, so a canvas link node could open file://, smb:// or any
// OS-registered scheme.

const BASE = 'http://127.0.0.1:8787';

test('only http(s) links go to the OS', () => {
  for (const u of [
    'file:///etc/passwd',
    'file://attacker/share',
    'smb://attacker/x',
    'ms-msdt:/id PCWDiagnostic',
    'javascript:alert(1)',
    'vscode://file/x',
    'not a url',
  ]) {
    assert.equal(isSafeExternalUrl(u), false, u);
  }
  for (const u of ['https://example.com/a', 'http://example.com/']) {
    assert.equal(isSafeExternalUrl(u), true, u);
  }
});

test('the app origin is matched as an origin, not a string prefix', () => {
  assert.equal(isAppUrl(`${BASE}/note/x`, BASE), true);
  assert.equal(isAppUrl('http://127.0.0.1:8787@evil.example/', BASE), false);
  assert.equal(isAppUrl('http://127.0.0.1:87870/', BASE), false);
  assert.equal(isAppUrl('https://example.com/', BASE), false);
});

// The handlers main.ts installs on the window. main.ts itself imports electron and
// starts the app at load, so it cannot run under plain Node; it passes these
// through unchanged, which the last test pins.

function recorder() {
  const opened: string[] = [];
  return { opened, open: (u: string) => void opened.push(u) };
}

test('window.open: app URLs stay in-app, web links go to the OS, the rest is dropped', () => {
  const r = recorder();
  const handler = windowOpenHandler(BASE, r.open);
  assert.deepEqual(handler({ url: `${BASE}/note/x` }), { action: 'allow' });
  assert.deepEqual(handler({ url: 'https://example.com/a' }), { action: 'deny' });
  for (const u of ['file:///etc/passwd', 'smb://attacker/x', 'ms-msdt:/id PCWDiagnostic', 'http://127.0.0.1:8787@evil.example/']) {
    assert.deepEqual(handler({ url: u }), { action: 'deny' }, u);
  }
  assert.deepEqual(r.opened, ['https://example.com/a', 'http://127.0.0.1:8787@evil.example/']);
});

test('will-navigate: the window never leaves the app origin', () => {
  const r = recorder();
  const listener = willNavigateHandler(BASE, r.open);
  const nav = (url: string) => {
    let prevented = false;
    listener({ preventDefault: () => void (prevented = true) }, url);
    return prevented;
  };
  assert.equal(nav(`${BASE}/note/x`), false);
  assert.equal(nav('https://example.com/a'), true);
  assert.equal(nav('file:///etc/passwd'), true);
  assert.equal(nav('smb://attacker/x'), true);
  assert.deepEqual(r.opened, ['https://example.com/a']);
});

test('main.ts installs exactly these handlers on the window', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /webContents\.setWindowOpenHandler\(windowOpenHandler\(/);
  assert.match(main, /webContents\.on\('will-navigate', willNavigateHandler\(/);
  // No second, inline handler that could bypass them.
  assert.equal(main.match(/setWindowOpenHandler\(/g)?.length, 1);
  assert.equal(main.match(/'will-navigate'/g)?.length, 1);
});
