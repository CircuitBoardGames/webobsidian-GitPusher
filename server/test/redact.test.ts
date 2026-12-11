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
