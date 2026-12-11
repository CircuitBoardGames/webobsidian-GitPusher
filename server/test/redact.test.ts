import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactUrlCreds } from '../src/lib/redact.js';

// webobsidian-GitPusher#24: a credential holding '/' or '@' made the old regex match nothing,
// so the WHOLE token came back; header forms were never masked.
const leaks = [
  ['fatal: unable to access https://x-access-token:ab/cd@github.com/o/r.git/', 'ab/cd'],
  ['https://dGhpcy9pcytiYXNlNjQ=@git.example/r', 'dGhpcy9pcytiYXNlNjQ='],
  ['Authorization: Basic dXNlcjpwYXNz', 'dXNlcjpwYXNz'],
  ['http.extraheader=Authorization: Bearer ghp_abc/def', 'ghp_abc/def'],
  ['curl -H "Bearer s3cr3t.tok/en"', 's3cr3t.tok/en'],
] as const;

for (const [line, secret] of leaks) {
  test(`masks ${JSON.stringify(secret)}`, () => {
    const out = redactUrlCreds(line);
    assert.ok(!out.includes(secret), out);
    assert.ok(out.includes('***'), out);
  });
}

test('a password holding @ is masked up to the host, not cut at its first @', () => {
  // the old regex stopped at the first '@' and left 'ss@' of the password in the output
  assert.equal(redactUrlCreds('remote: https://user:p@ss@host.example/repo.git'), 'remote: https://***@host.example/repo.git');
});

test('keeps the plain token form it already handled, and text with no credential', () => {
  assert.equal(redactUrlCreds('push https://ghp_TOKEN@github.com/o/r.git failed'), 'push https://***@github.com/o/r.git failed');
  assert.equal(redactUrlCreds('fatal: repository https://github.com/o/r.git not found'), 'fatal: repository https://github.com/o/r.git not found');
  assert.equal(redactUrlCreds(undefined), '');
});

// Review of 0ca6b61 (F2): quoted, JSON and scheme-less header forms, and a bare `token <cred>`.
const headerLeaks = [
  ['{"Authorization":"Basic dXNlcjpwYXNz"}', 'dXNlcjpwYXNz'],
  ['Authorization: "Basic dXNlcjpwYXNz"', 'dXNlcjpwYXNz'],
  ['{"headers":{"authorization":"token ghp_SECRET123"}}', 'ghp_SECRET123'],
  ['Authorization: ghp_SECRET123', 'ghp_SECRET123'],
  ['remote: used token ghp_SECRET123 for push', 'ghp_SECRET123'],
  ['sent Basic dXNlcjpwYXNz', 'dXNlcjpwYXNz'],
  ['Bearer ***SECRET', 'SECRET'],
  // review of 5ea7dba: a quoted credential after a scheme word, and schemes beyond Basic/Bearer/token
  ['Bearer "ghp_QUOTED1"', 'ghp_QUOTED1'],
  ["Bearer 'ghp_QUOTED2'", 'ghp_QUOTED2'],
  ['Authorization: Bearer "ghp_QUOTED3"', 'ghp_QUOTED3'],
  ["Authorization: Basic 'dXNlcjpxdW90ZWQ='", 'dXNlcjpxdW90ZWQ='],
  ['Authorization: Negotiate YIIGhgYGKwYBBQUC', 'YIIGhgYGKwYBBQUC'],
  ['Authorization: NTLM TlRMTVNTUAABAAAA', 'TlRMTVNTUAABAAAA'],
] as const;

for (const [line, secret] of headerLeaks) {
  test(`masks ${JSON.stringify(secret)} in ${JSON.stringify(line)}`, () => {
    const out = redactUrlCreds(line);
    assert.ok(!out.includes(secret), out);
    assert.ok(out.includes('***'), out);
  });
}

test('leaves a short word after token alone', () => {
  assert.equal(redactUrlCreds('the token expired'), 'the token expired');
});

// Review of 0ca6b61 (F1, F4): `scheme://\S*@` and an unanchored scheme are quadratic on these. The
// redactor runs in the error middleware, so each 100 KB input must take well under a second (the
// regex form took several seconds at 80 KB).
const slowInputs = {
  'scheme runs with no @': 'http://'.repeat(100_000 / 7),
  'short scheme runs': 'a://'.repeat(100_000 / 4),
  'one long scheme-char run': 'a'.repeat(100_000),
  'header words with no colon': 'authorization '.repeat(100_000 / 14),
  'bearer then whitespace': `Bearer${' '.repeat(100_000)}`,
  'token then whitespace': `token${' \t'.repeat(50_000)}`,
  'header then whitespace': `Authorization:${' '.repeat(100_000)}`,
  'repeated bearer words': 'bearer '.repeat(100_000 / 7),
};
for (const [name, input] of Object.entries(slowInputs)) {
  test(`linear on ${name}`, () => {
    const t0 = performance.now();
    redactUrlCreds(input);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${name}: ${ms.toFixed(0)} ms`);
  });
}
