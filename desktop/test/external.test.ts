import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAppUrl, isSafeExternalUrl } from '../src/external';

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
